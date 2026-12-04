// The ledger and its audit entries are updated together with R2 conditional writes.
const reply=(value,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"no-store"}});
const ledgerKey="desk/ledger-v1.json";
async function readLedger(bucket){
 const obj=await bucket.get(ledgerKey);
 return {state:obj?await obj.json():{records:[],events:[]},etag:obj?.etag};
}
async function update(bucket,fn){
 for(let attempt=0;attempt<6;attempt++){
  const {state,etag}=await readLedger(bucket);
  const result=fn(state);
  if(result instanceof Response)return result;
  const saved=await bucket.put(ledgerKey,JSON.stringify(state),{onlyIf:etag?{etagMatches:etag}:{etagDoesNotMatch:"*"}});
  if(saved)return reply(result);
 }
 return reply({error:"Another review just changed. Please retry."},409);
}
async function digest(bytes){
 const hash=await crypto.subtle.digest("SHA-256",bytes);
 return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,"0")).join("");
}
async function backfill(bucket){
 const {state}=await readLedger(bucket);
 const hashes=new Map();
 for(const r of state.records.filter(x=>!x.hash&&!x.legacy)){
  const source=await bucket.get("desk/files/"+r.id);
  if(source)hashes.set(r.id,await digest(await source.arrayBuffer()));
 }
 if(hashes.size)await update(bucket,state=>{
  for(const r of state.records)if(hashes.has(r.id))r.hash=hashes.get(r.id);
  return {updated:true};
 });
}
function classify(r,state,log){
 const matches=duplicateMatches(r,state.records);
 const exact=matches.find(x=>x.exact);
 if(exact){
  r.stage="Rejected";r.rejectedAgainst=exact.prior.id;
  log("Rejected duplicate",exact.prior.id+" · "+exact.reasons.join(", "));
 }else if(matches.length){
  if(r.stage!=="Duplicate review")log("Flagged for review",matches.map(m=>m.prior.id).join(", "));
  r.stage="Duplicate review";
 }else if(r.stage==="Duplicate review")r.stage="In review";
 return matches;
}
async function handle(req,env){
 const path=new URL(req.url).pathname;
 if(!path.startsWith("/api/"))return serveAsset(path);
 if(env.DESK_BACKEND_KEY)return supabaseDesk(req,env);
 const bucket=env.BUCKET;
 if(!bucket)return reply({error:"Invoice storage is unavailable."},503);
 if(req.method!=="GET"&&req.headers.get("origin")&&req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Invalid origin."},403);
 if(path==="/api/desk"&&req.method==="GET")return reply((await readLedger(bucket)).state);
 if(path==="/api/legacy"&&req.method==="POST"){
  const old=await req.json(),d=old.data;
  if(!d||!Object.keys(fields).every(k=>typeof d[k]==="string")||!Array.isArray(d.items)||!Number.isFinite(Date.parse(old.at)))return reply({error:"Invalid historical record."},400);
  const fingerprint=await digest(new TextEncoder().encode(JSON.stringify([old.at,matchingFields(d)])));
  const id="historical-"+fingerprint;
  return update(bucket,state=>{
   const existing=state.records.find(r=>r.id===id);if(existing)return existing;
   const r={id,legacy:true,fingerprint,fileName:String(old.fileName||"Earlier approval"),at:old.at,stage:"Approved",version:1,data:d,original:old.original||d};
   state.records.unshift(r);state.events.push({id,at:old.at,action:"Earlier approval",detail:r.fileName});return r;
  });
 }
 const match=path.match(/^\/api\/invoices\/([a-f0-9-]{36})(\/file)?$/);
 if(!match)return reply({error:"Unknown route."},404);
 const [,id,source]=match,key="desk/files/"+id;
 if(source&&req.method==="GET"){
  const obj=await bucket.get(key);if(!obj)return reply({error:"Source unavailable."},404);
  const headers=new Headers({"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"});obj.writeHttpMetadata(headers);return new Response(obj.body,{headers});
 }
 if(source)return reply({error:"Unsupported method."},405);
 const now=new Date().toISOString();
 if(req.method==="POST"){
  const form=await req.formData(),file=form.get("file");
  if(!file||typeof file==="string"||file.size>10485760||!file.size||!(/\.(pdf|jpe?g|png)$/i).test(file.name))return reply({error:"Choose a PDF, JPG or PNG up to 10 MB."},400);
  await backfill(bucket);
  const bytes=await file.arrayBuffer();
  const hash=await digest(bytes);
  const stored=await bucket.put(key,bytes,{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:/\.pdf$/i.test(file.name)?"application/pdf":/\.png$/i.test(file.name)?"image/png":"image/jpeg"}});
  if(!stored){
   const prior=await bucket.get(key);
   if(!prior||await digest(await prior.arrayBuffer())!==hash)return reply({error:"Upload ID already used."},409);
  }
  return update(bucket,state=>{
   const existing=state.records.find(r=>r.id===id);if(existing)return existing;
   const r={id,hash,fileName:file.name,at:now,stage:"Uploaded",version:1,data:parseInvoice(""),original:null,raw:""};
   state.records.push(r);state.events.push({id,at:now,action:"Uploaded",detail:file.name});
   const same=state.records.find(p=>p.id!==id&&p.hash===hash);
   if(same){r.data=structuredClone(same.original||same.data);classify(r,state,(action,detail)=>state.events.push({id,at:now,action,detail}));}
   return r;
  });
 }
 if(req.method!=="PATCH")return reply({error:"Unsupported method."},405);
 const change=await req.json();
 return update(bucket,state=>{
  const r=state.records.find(x=>x.id===id);if(!r)return reply({error:"Invoice missing."},404);
  if(r.version!==change.version||["Approved","Rejected"].includes(r.stage))return reply({error:"Invoice changed. Reopen it from history."},409);
  const log=(action,detail)=>state.events.push({id,at:now,action,detail});
  if(change.action==="extract"&&["Uploaded","Read error"].includes(r.stage)){
   r.raw=String(change.raw||"");r.original=parseInvoice(r.raw);r.data=r.original;r.stage="In review";log("Extracted",r.data.items.length+" line items");classify(r,state,log);
  }else if(change.action==="fail"&&["Uploaded","Read error"].includes(r.stage)){
   r.stage="Read error";log("Read error",String(change.error||"Could not read file."));
  }else if(["edit","approve"].includes(change.action)){
   const d=change.data;
   if(!d||!Object.keys(fields).every(k=>typeof d[k]==="string")||!Array.isArray(d.items)||!d.items.every(row=>row&&Object.keys(columns).every(k=>typeof row[k]==="string")))return reply({error:"Invalid invoice fields."},400);
   const changes=[...Object.keys(fields),"items"].filter(k=>JSON.stringify(d[k])!==JSON.stringify(r.data[k]));
   if(changes.length)log("Edited",changes.map(k=>fields[k]||"Line items").join(", "));
   r.data=d;
   const matches=classify(r,state,log);
   if(change.action==="approve"&&r.stage!=="Rejected"){
    if(matches.length)return reply({error:"Review each possible duplicate before approving."},409);
    const v=inspect(d,[]);if(v.issues.length)return reply({error:v.issues.join(" ")},409);
    r.stage="Approved";
   }else if(!matches.length)r.stage="In review";
   if(r.stage==="Approved")log("Approved",d.currency+" "+d.total);
  }else if(["confirm","dismiss"].includes(change.action)){
   const matches=classify(r,state,log);
   if(r.stage!=="Rejected"){
    const m=matches.find(x=>x.prior.id===change.priorId&&x.signature===change.signature);
    if(!m)return reply({error:"Match details changed. Reopen this invoice."},409);
    if(change.action==="confirm"){
     r.stage="Rejected";r.rejectedAgainst=m.prior.id;log("Reviewer confirmed duplicate",m.prior.id);
    }else{
     (r.dismissed??={})[m.prior.id]=m.signature;log("Reviewer dismissed match",m.prior.id);classify(r,state,log);
    }
   }
  }else return reply({error:"This action is unavailable."},400);
  r.version++;return r;
 });
}
export default {async fetch(req,env){try{return await handle(req,env);}catch{return reply({error:"Could not complete the storage request. Please retry."},500);}}};
