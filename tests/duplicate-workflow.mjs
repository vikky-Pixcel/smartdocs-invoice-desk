// Run after python scripts/build.py. Exercise the packaged HTTP handler with an in-memory bucket.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const bundle=await readFile(new URL("../dist/server/index.js",import.meta.url));
const {default:worker}=await import("data:text/javascript;base64,"+bundle.toString("base64"));
const objects=new Map();let sequence=0;
const bucket={async get(k){const o=objects.get(k);return o&&{body:o.bytes,writeHttpMetadata:h=>h.set("Content-Type","application/pdf"),etag:o.etag,json:async()=>JSON.parse(o.bytes),arrayBuffer:async()=>Uint8Array.from(o.bytes).buffer};},
 async put(k,v,{onlyIf}={}){const old=objects.get(k);
 if((onlyIf?.etagDoesNotMatch==="*"&&old)||(onlyIf?.etagMatches&&old?.etag!==onlyIf.etagMatches))return null;
 const o={etag:String(++sequence),bytes:Buffer.from(v)};objects.set(k,o);return o;}};
async function call(path,method,body){
 const form=body instanceof FormData;
 const response=await worker.fetch(new Request("https://desk.test/api/invoices/"+path,{method,headers:form?{}:{"Content-Type":"application/json"},body:form?body:JSON.stringify(body)}),{BUCKET:bucket});
 return [response.status,await response.json()];
}
async function upload(bytes){const form=new FormData();form.append("file",new Blob([bytes]),"test.pdf");return (await call(crypto.randomUUID(),"POST",form))[1];}
async function action(r,action,args={}){return call(r.id,"PATCH",{action,version:r.version,...args});}
const source=n=>`Juniper Stationery
Invoice number: ${n}
Invoice date: 2026-11-30
Currency: INR
Description Qty Rate Amount
Paper 3 500.00 1500.00
Subtotal: 1500.00
Tax: 150.00
Total: 1650.00`;
const extract=async(r,n)=>(await action(r,"extract",{raw:source(n)}))[1];
const first=await extract(await upload("original"),"JS-104");
assert.equal(first.stage,"In review");
const hashCopy=await upload("original");assert.equal(hashCopy.stage,"Rejected");assert.equal(hashCopy.hash.length,64);
const numberCopy=await extract(await upload("different bytes"),"JS-104");assert.equal(numberCopy.stage,"Rejected");
assert.equal((await action(numberCopy,"approve",{data:numberCopy.data}))[0],409);
const fuzzy=await extract(await upload("new scan"),"JS-105");assert.equal(fuzzy.stage,"Duplicate review");
assert.equal((await action(fuzzy,"approve",{data:fuzzy.data}))[0],409);
const {duplicateMatches}=await import("../web/review.mjs");
const history=()=>JSON.parse(objects.get("desk/ledger-v1.json").bytes).records;
let reviewed=fuzzy;
for(const m of duplicateMatches(reviewed,history())){
 reviewed=(await action(reviewed,"dismiss",{priorId:m.prior.id,signature:m.signature}))[1];
}
assert.equal(reviewed.stage,"In review");
assert.equal((await action(reviewed,"approve",{data:reviewed.data}))[1].stage,"Approved");
const other=await extract(await upload("another scan"),"JS-106");
const m=duplicateMatches(other,history())[0];
assert.equal((await action(other,"confirm",{priorId:m.prior.id,signature:m.signature}))[1].stage,"Rejected");
const events=JSON.parse(objects.get("desk/ledger-v1.json").bytes).events;
assert.ok(events.some(e=>e.action==="Reviewer dismissed match"));
assert.ok(events.some(e=>e.action==="Reviewer confirmed duplicate"));
console.log("Full-history rejection, SHA-256, fuzzy hold, dismiss, confirm, approval and audit passed.");
const originalFile=await readFile(new URL("../web/samples/01-clean.pdf",import.meta.url));
const pending=await upload(originalFile);
const failed=(await action(pending,"fail",{error:"Simulated interrupted reader"}))[1];
assert.equal(failed.stage,"Read error");
const stored=await worker.fetch(new Request("https://desk.test/api/invoices/"+failed.id+"/file"),{BUCKET:bucket});
assert.equal(stored.status,200);assert.deepEqual(Buffer.from(await stored.arrayBuffer()),originalFile);
const recovered=await extract(failed,"UNIQUE-7802");
assert.ok(["In review","Duplicate review"].includes(recovered.stage));
assert.equal(recovered.id,pending.id);
assert.equal((await action(failed,"edit",{data:recovered.data}))[0],409);
assert.equal(history().filter(r=>r.id===pending.id).length,1);
console.log("Original file retrieval, retry after failure and stale-save checks passed.");
