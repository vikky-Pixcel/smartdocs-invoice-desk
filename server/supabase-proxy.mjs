// Runs only behind the existing private clerk site's access controls.
async function supabaseDesk(req,env) {
 const path=new URL(req.url).pathname;
 if(req.method!=="GET" && req.headers.get("origin") && req.headers.get("origin")!==new URL(req.url).origin) return reply({error:"Invalid origin."},403);
 const endpoint="https://itfvpjeicsplgcaiklub.supabase.co/functions/v1/invoice-desk";
 const hdr={"x-desk-backend":env.DESK_BACKEND_KEY};
 const bucket=env.BUCKET, marker="desk/supabase-v1-complete";
 if(!await bucket.head(marker)){
  const {state,etag}=await readLedger(bucket);
  const startKey="desk/supabase-copy-progress";
  const progress=await bucket.get(startKey);
  const progressState=progress?await progress.json():{};
  let index=progressState.tag===etag?(progressState.index||0):0;
  let count=0;
  for(;index<state.records.length&&count<9;index++){
   const r=state.records[index];if(r.legacy)continue;
   const file=await bucket.get("desk/files/"+r.id);
   if(!file)throw Error("Original missing during migration");
   const bytes=await file.arrayBuffer(),hash=await digest(bytes);
   if(r.hash&&r.hash!==hash)throw Error("Invoice checksum mismatch");
   const response=await fetch(endpoint+"/migration/file/"+r.id,{method:"POST",headers:{...hdr,"Content-Type":file.httpMetadata?.contentType||"application/octet-stream","x-file-hash":hash},body:bytes});
   if(!response.ok)throw Error("Original transfer failed");
   count++;
  }
  if(index<state.records.length){
   await bucket.put(startKey,JSON.stringify({tag:etag,index}));
   return reply({error:"Copying existing invoice history. Refresh shortly."},503);
  }
  const response=await fetch(endpoint+"/migration/state",{method:"POST",headers:{...hdr,"Content-Type":"application/json"},body:JSON.stringify(state)});
  if(!response.ok)throw Error("History transfer failed");
  await bucket.put(marker,JSON.stringify({at:new Date().toISOString(),records:state.records.length,events:state.events.length}));
 }
 const headers=new Headers(hdr);
 if(req.headers.has("content-type"))headers.set("Content-Type",req.headers.get("content-type"));
 return fetch(endpoint+path,{method:req.method,headers,body:["GET","HEAD"].includes(req.method)?undefined:req.body});
}
