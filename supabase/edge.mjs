// Deployed beside the shared review rules and Worker handler by scripts/deploy-supabase.
import worker from "./handler.mjs";
const origin = "https://invoice-desk-khaki.vercel.app";
const base = Deno.env.get("SUPABASE_URL");
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const headers = {apikey:key,Authorization:"Bearer "+key};
const json = (value,status=200)=>Response.json(value,{status});
const sha = async value=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",typeof value==="string"?new TextEncoder().encode(value):value)),b=>b.toString(16).padStart(2,"0")).join("");
async function db(path,body) {
 const r=await fetch(base+"/rest/v1/"+path,{method:body===undefined?"GET":"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify(body)});
 if(!r.ok) throw Error("Database unavailable");
 return r.json();
}
const rpc=(name,args={})=>db("rpc/desk_"+name,args);
const objPath=id=>base+"/storage/v1/object/invoice-originals/"+id;
async function saveFile(id,bytes,type){
 const r=await fetch(objPath(id),{method:"POST",headers:{...headers,"Content-Type":type},body:bytes});
 if(r.ok)return true;
 const error=await r.json().catch(()=>({}));
 if(error.statusCode==="409"||error.error==="Duplicate"||error.error==="ResourceAlreadyExists")return false;
 throw Error("Storage write failed");
}
function bucket(){
 let before;
 return {
 async get(path){
  if(path==="desk/ledger-v1.json"){
   before=await rpc("snapshot");
   return {etag:String(before.revision),json:async()=>structuredClone({records:before.records,events:before.events})};
  }
  const r=await fetch(objPath(path.split("/").pop()),{headers});
  if(!r.ok){if(r.status===404||r.status===400)return null;throw Error("Storage unavailable");}
  return {body:r.body,arrayBuffer:()=>r.arrayBuffer(),writeHttpMetadata:h=>h.set("Content-Type",r.headers.get("content-type")||"application/octet-stream")};
 },
 async put(path,value,options){
  if(path!=="desk/ledger-v1.json")return saveFile(path.split("/").pop(),value,options.httpMetadata.contentType);
  const state=JSON.parse(value),prior=new Map(before.records.map(r=>[r.id,JSON.stringify(r)]));
  return rpc("commit",{expected:before.revision,changes:state.records.filter(r=>prior.get(r.id)!==JSON.stringify(r)),additions:state.events.slice(before.events.length)});
 }};
}
async function route(req){
 const path=new URL(req.url).pathname.replace(/^.*?\/invoice-desk(?=\/|$)/,"");
 const staffKey=req.headers.get("x-desk-backend");
 const staff=staffKey && /^[a-f0-9]{64}$/.test(staffKey) && (await db("desk_backend_keys?select=hash&hash=eq."+await sha(staffKey))).length===1;
 const session=req.headers.get("x-desk-session")||"";
 if(!staff&&!/^[a-f0-9]{64}$/.test(session))return json({error:"Open Invoice Desk to start an upload session."},401);
 const owner=await sha(session);
 if(staff&&path==="/migration/state"&&req.method==="POST"){
  const {records,events}=await req.json();
  if(!Array.isArray(records)||!Array.isArray(events))return json({error:"Invalid history"},400);
  return json({imported:await rpc("commit",{expected:0,changes:records,additions:events})});
 }
 const mig=path.match(/^\/migration\/file\/([a-f0-9-]{36})$/);
 if(staff&&mig&&req.method==="POST"){
  const bytes=await req.arrayBuffer(),expected=req.headers.get("x-file-hash");
  if(await sha(bytes)!==expected)return json({error:"Checksum mismatch"},400);
  if(!await saveFile(mig[1],bytes,req.headers.get("content-type"))){
   const r=await fetch(objPath(mig[1]),{headers});
   if(!r.ok||await sha(await r.arrayBuffer())!==expected)return json({error:"Existing file differs"},409);
  }
  return json({ok:true});
 }
 const match=path.match(/^\/api\/invoices\/([a-f0-9-]{36})(\/file)?$/);
 const desk=path==="/api/desk"&&req.method==="GET";
 if(!staff && !(await db("desk_revision?select=revision&revision=gt.0")).length)return json({error:"Storage is being initialized. Please retry shortly."},503);
 if(!match&&!desk&&!(staff&&path==="/api/legacy"&&req.method==="POST"))return json({error:"Unknown route"},404);
 const storage=bucket();
 if(!staff&&desk){
  const claims=await db("desk_uploads?select=id&owner_hash=eq."+owner);
  if(!claims.length)return json({records:[],events:[]});
  const ids=new Set(claims.map(c=>c.id)),s=await rpc("snapshot");
  return json({records:s.records.filter(r=>ids.has(r.id)).map(visitorRecord),events:s.events.filter(e=>ids.has(e.id)).map(e=>({...e,detail:""}))});
 }
 let body;
 const opts={method:req.method,headers:new Headers()};
 if(match&&!match[2]&&req.method==="POST"){
  const form=await req.formData(),file=form.get("file");
  if(!(file instanceof File)||file.size===0||file.size>10485760)return json({error:"Choose a PDF, JPG or PNG up to 10 MB."},400);
  const bytes=await file.arrayBuffer(),m=new Uint8Array(bytes);
  const valid=/\.pdf$/i.test(file.name)?String.fromCharCode(...m.slice(0,5))==="%PDF-":/\.png$/i.test(file.name)?[137,80,78,71,13,10,26,10].every((b,i)=>m[i]===b):/\.jpe?g$/i.test(file.name)&&m[0]===255&&m[1]===216&&m[2]===255;
  if(!valid)return json({error:"The file contents do not match a supported invoice format."},400);
  if(!staff){
   const net=(req.headers.get("x-forwarded-for")||"unknown").split(",").pop().trim();
   const code=await rpc("reserve",{doc:match[1],owner_key:owner,network_key:await sha(key+"|"+net),fingerprint:await sha(bytes)});
   if(code!==200&&code!==201)return json({error:code===429?"Hourly upload limit reached. Please try later.":"Upload ID unavailable."},code);
  }
  body=form;
 }else{
  if(!staff&&(!match||!(await db("desk_uploads?select=id&id=eq."+match[1]+"&owner_hash=eq."+owner)).length))return json({error:"Invoice unavailable."},404);
  if(req.method==="PATCH"||req.method==="POST"){
   const change=await req.json();
   if(!staff&&(!["extract","fail"].includes(change.action)||String(change.raw||change.error||"").length>300000))return json({error:"Clerk access required."},403);
   opts.headers.set("Content-Type","application/json");body=JSON.stringify(change);
  }
 }
 const result=await worker.fetch(new Request("https://desk.internal"+path,{...opts,body}),{BUCKET:storage});
 if(!staff&&result.ok&&match&&!match[2])return json(visitorRecord(await result.json()));
 return result;
}
function visitorRecord(record){
 const {dismissed,rejectedAgainst,...safe}=record;
 return safe;
}
Deno.serve(async req=>{
 const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"content-type,x-desk-session","Access-Control-Allow-Methods":"GET,POST,PATCH,OPTIONS","Cache-Control":"no-store","Vary":"Origin"};
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 let r;try{r=await route(req);}catch{r=json({error:"Invoice storage could not complete this request. Please retry."},503);}
 const h=new Headers(r.headers);for(const [k,v] of Object.entries(cors))h.set(k,v);
 return new Response(r.body,{status:r.status,headers:h});
});
