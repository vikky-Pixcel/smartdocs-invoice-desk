import {workspaceFetch,visitor} from "./workspace.mjs";
import {fields,columns,inspect,duplicateMatches} from "./review.mjs";
import {readInvoice} from "./read.mjs";
const $=id=>document.getElementById(id);
const el=(tag,txt)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;return n;};
const samples={"01-clean.pdf":"Clean invoice","02-scan.png":"Skewed scan","03-wrapped.pdf":"Wrapped line item","04-missing.pdf":"Missing invoice number","05-mismatch.pdf":"Total mismatch","06-resubmitted.pdf":"Duplicate of clean invoice"};
for(const [file,label] of Object.entries(samples))$("sample").add(new Option(label,file));
let records=[],events=[],legacy=[],current=null,data=null,raw="",locked=false,saving=false,busy=false,dirty=false;
const status=t=>$("message").textContent=t;
const all=()=>[...records,...legacy];
const approved=()=>all().filter(r=>r.stage==="Approved"&&r.id!==current?.id);
const link=(r,label)=>{const a=el("a",label||r.data.vendor||r.fileName);a.href="#review/"+r.id;return a;};
const time=t=>new Date(t).toLocaleString();
async function api(path,options){
 const response=await workspaceFetch(path,{cache:"no-store",...options});
 if(!response.ok){const error=await response.json().catch(()=>({}));throw Object.assign(Error(error.error||"Site storage is unavailable."),{status:response.status});}
 return response.json();
}
async function refresh(){const desk=await api("/api/desk");records=desk.records;events=desk.events;lists();}
function list(container,entries,empty){
 container.replaceChildren();if(!entries.length)container.append(el("p",empty));
 for(const r of entries){const row=el("div");row.className="entry";row.append(link(r),el("span",r.stage));container.append(row);}
}
function lists(){
 const sorted=all().sort((a,b)=>b.at.localeCompare(a.at)),waiting=sorted.filter(r=>!["Approved","Rejected"].includes(r.stage)),done=sorted.filter(r=>r.stage==="Approved").length;
 $("metrics").replaceChildren();
 for(const [label,value] of [["Total invoices",sorted.length],["Awaiting review",waiting.length],["Approved",done]]){
  const tile=el("article");tile.className="metric";tile.append(el("span",label),el("strong",value));$("metrics").append(tile);
 }
 $("bars").replaceChildren();
 for(const stage of ["Uploaded","In review","Duplicate review","Read error","Approved","Rejected"]){const n=sorted.filter(r=>r.stage===stage).length,row=el("div"),bar=el("meter");row.className="barrow";bar.max=Math.max(1,sorted.length);bar.value=n;bar.setAttribute("aria-label",stage);row.append(el("span",stage+" · "+n),bar);$("bars").append(row);}
 list($("recent"),sorted.slice(0,5),"Your first upload will appear here.");
 list($("queue"),waiting,"No invoices waiting for review.");
 const query=$("search").value.toLowerCase(),stage=$("filter").value;
 const filtered=sorted.filter(r=>(stage==="All statuses"||r.stage===stage)&&[r.data.vendor,r.data.number,r.fileName].join(" ").toLowerCase().includes(query));
 const register=$("register");register.replaceChildren();if(!filtered.length)register.append(el("p","No matching invoices."));
 else{const wrap=el("div"),table=el("table"),hr=el("tr");wrap.className="tablewrap";for(const label of ["Invoice / file","Vendor","Total","Status","Received"])hr.append(el("th",label));table.append(hr);
 for(const r of filtered){const tr=el("tr"),td=el("td");td.append(link(r,r.data.number||r.fileName));tr.append(td,...[r.data.vendor||"—",[r.data.currency,r.data.total].filter(Boolean).join(" ")||"—",r.stage,time(r.at)].map(v=>el("td",v)));table.append(tr);}wrap.append(table);register.append(wrap);}
 $("timeline").replaceChildren();const log=[...events,...legacy.map(r=>({id:r.id,at:r.at,action:"Approved in earlier version",detail:r.fileName}))].sort((a,b)=>b.at.localeCompare(a.at));
 if(!log.length)$("timeline").append(el("p","Activity will appear after the first upload."));
 for(const event of log){const row=el("article");row.className="event";row.append(el("small",time(event.at)),el("b",event.action));const r=sorted.find(r=>r.id===event.id);if(r)row.append(link(r,r.data.number||r.fileName));row.append(el("p",event.detail));$("timeline").append(row);}
}
function route(){
 const [requested,id]=location.hash.slice(1).split("/"),pages=["dashboard","upload","review","history","audit"],page=pages.includes(requested)?requested:"dashboard";
 for(const name of pages)$(name+"Page").hidden=name!==page;
 for(const a of document.querySelectorAll(".tabs a")){if(a.hash==="#"+page)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");}
 if(page==="review"){
  const r=all().find(x=>x.id===id);
  $("queue").hidden=Boolean(r);$("reviewBody").hidden=!r;
  if(r&&current!==r)openRecord(r);
  if(!r)$("reviewSubtitle").textContent="Choose an invoice from the review queue.";
 }
}
function openRecord(r){
 current=r;data=structuredClone(r.data);raw=r.raw||"";locked=visitor||["Approved","Rejected"].includes(r.stage);dirty=false;
 $("reviewSubtitle").textContent=r.fileName+" · "+r.stage;
 $("paper").replaceChildren();$("pageinfo").textContent="";$("sourceSize").hidden=true;
 if(r.legacy)$("paper").append(el("p","The earlier version saved reviewed fields only."));
 else{
  const path="/api/invoices/"+r.id+"/file";const a=el("a","Open original file");a.href=path;a.target="_blank";a.rel="noopener";if(!visitor)$("paper").append(a);
  previewSource(r);

 }
 render();
}
async function storedFile(record){
 const path="/api/invoices/"+record.id+"/file";
  const response=await workspaceFetch(path,{cache:"no-store"});
  if(!response.ok)throw Error("Could not load the stored file.");
  return new File([await response.blob()],record.fileName,{type:response.headers.get("Content-Type")||""});
}
async function previewSource(record){
 const paper=$("paper"),note=el("p","Opening original…");paper.append(note);
 paper.classList.remove("enlarged");paper.scrollTop=0;
 const zoom=$("sourceSize");zoom.textContent="Enlarge";zoom.setAttribute("aria-pressed","false");
 let pages=0;
 try{
  const file=await storedFile(record);
  if(current!==record)return;
  await readInvoice(file,canvas=>{
   if(current!==record)return;
   pages++;canvas.setAttribute("role","img");paper.append(canvas);note.remove();
   $("pageinfo").textContent=pages+(pages===1?" page":" pages");zoom.hidden=false;
  },()=>{},{extract:false});
 }catch(error){
  if(current!==record)return;
  note.textContent="Preview unavailable. "+error.message;paper.append(note);
 }
}
$("sourceSize").onclick=()=>{
 const enlarged=$("paper").classList.toggle("enlarged");
 $("sourceSize").textContent=enlarged?"Fit page":"Enlarge";
 $("sourceSize").setAttribute("aria-pressed",String(enlarged));
};
window.addEventListener("hashchange",route);
$("search").oninput=lists;$("filter").onchange=lists;
async function patch(r,action,extra){
 return api("/api/invoices/"+r.id,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({version:r.version,action,...extra})});
}
async function extractStored(r,file){
 let raw;
 try{raw=await readInvoice(file,()=>{},status);}
 catch(error){await patch(r,"fail",{error:error.message});throw Error("Original saved in Invoice history. "+error.message);}
 return patch(r,"extract",{raw});
}
async function retryExtraction(){
 const record=current;if(saving||dirty||!record)return;
 saving=true;checks();status("Retrying extraction from the saved original…");
 try{
  await extractStored(record,await storedFile(record));await refresh();
  if(current===record)openRecord(records.find(r=>r.id===record.id));
  status("Saved original processed.");
 }catch(error){status(error.message);await refresh().catch(()=>{});if(current===record)openRecord(records.find(r=>r.id===record.id)||record);}
 finally{saving=false;if(data)checks();}
}
async function upload(file){
 if(busy||!file)return;
 if(file.size>10485760||!file.size||!(/\.(pdf|png|jpe?g)$/i).test(file.name)){status("Choose a PDF, PNG or JPEG up to 10 MB.");return;}
 busy=true;$("upload").disabled=$("sample").disabled=true;status("Saving original invoice…");
 let r;
 try{
  const form=new FormData();form.append("file",file,file.name);
  r=await api("/api/invoices/"+crypto.randomUUID(),{method:"POST",body:form});
  records.push(r);lists();
  if(r.stage==="Rejected"){
   await refresh();current=null;location.hash="review/"+r.id;route();status(visitor?"Submission received and flagged as a duplicate.":"Exact duplicate rejected. See the matching record below.");return;
  }
  r=await extractStored(r,file);await refresh();current=null;location.hash="review/"+r.id;route();status(r.stage==="Rejected"?"Duplicate rejected.":r.stage==="Duplicate review"?"Possible duplicate. Compare the records below.":"Original saved. Extracted fields are ready to review.");
 }catch(e){status(e.message);try{await refresh();}catch{}}
 finally{busy=false;$("upload").disabled=$("sample").disabled=false;}
}
$("upload").onclick=()=>$("file").click();
$("file").onchange=()=>{const f=$("file").files[0];$("file").value="";upload(f);};
$("sample").onchange=async()=>{const n=$("sample").value;$("sample").value="";if(n){try{const resp=await fetch("./samples/"+n);if(!resp.ok)throw Error("Sample unavailable.");await upload(new File([await resp.blob()],n));}catch(e){status(e.message);}}};
const drop=$("drop");drop.ondragover=e=>{e.preventDefault();drop.classList.add("over");};drop.ondragleave=()=>drop.classList.remove("over");drop.ondrop=e=>{e.preventDefault();drop.classList.remove("over");upload(e.dataTransfer.files[0]);};
function input(obj,key,label){
 const l=el("label",label),i=el("input");i.value=obj[key];i.autocomplete="off";i.disabled=locked;
 i.oninput=()=>{obj[key]=i.value;dirty=true;checks();};l.append(i);return l;
}
function render(){
 const editor=$("editor");editor.replaceChildren();const grid=el("div");grid.className="grid";
 for(const [k,label] of Object.entries(fields))grid.append(input(data,k,label));
 const lines=el("fieldset");lines.append(el("legend","Line items"));
 for(const [i,r] of data.items.entries()){
  const row=el("div");row.className="item";for(const [k,label] of Object.entries(columns))row.append(input(r,k,label));
  const del=el("button","×");del.setAttribute("aria-label","Remove line "+(i+1));del.disabled=locked;del.onclick=()=>{dirty=true;data.items.splice(i,1);render();};row.append(del);lines.append(row);
 }
 const add=el("button","Add line");add.disabled=locked;add.onclick=()=>{dirty=true;data.items.push({description:"",qty:"",rate:"",amount:""});render();};lines.append(add);
 const check=el("div");check.className="checks";check.id="checks";check.setAttribute("aria-live","polite");
 const hint=el("p");hint.id="approvalHint";hint.setAttribute("role","status");
 const approve=el("button","Record approval");approve.id="approve";approve.onclick=()=>save("approve");approve.setAttribute("aria-describedby","approvalHint");
 const transcript=el("details");transcript.append(el("summary","Extracted source text"),el("pre",raw));
 const draft=el("button","Save changes");draft.id="draft";draft.onclick=()=>save("edit");const bar=el("div");bar.className="savebar";bar.append(approve,draft);
 if(["Uploaded","Read error"].includes(current.stage)){
  const retry=el("button","Retry extraction");retry.id="retry";retry.onclick=retryExtraction;bar.append(retry);
 }
 editor.append(grid,lines,check,hint,bar,transcript);checks();
}
function checks(){
 if(visitor){
  $("checks").textContent="Your document is saved. A clerk can review the fields and any duplicate matches.";
  $("state").textContent=current.stage;
  $("approvalHint").textContent="Submission reference "+current.id;
  $("approve").hidden=$("draft").hidden=true;
  return;
 }
 if($("retry"))$("retry").disabled=saving||dirty;
 for(const control of $("editor").querySelectorAll("input,fieldset button"))control.disabled=saving||locked;
 const {issues}=inspect(data,[]),box=$("checks"),rejected=current.stage==="Rejected";
 const matches=duplicateMatches({...current,data},records);
 const match=matches[0];
 box.replaceChildren(el("b",rejected?"Duplicate rejected":locked?"Approval recorded":"Review checks"));
 if(!locked||rejected){
  const shown=rejected?matches.filter(m=>m.prior.id===current.rejectedAgainst):matches;
  if(rejected&&!shown.length){const prior=records.find(r=>r.id===current.rejectedAgainst);if(prior)shown.push({prior,reasons:["Duplicate confirmed"]});}
  for(const m of shown){
   box.append(el("p",m.reasons.join(" · ")),link(m.prior,"Open matching record"));
   const wrap=el("div"),table=el("table"),head=el("tr");wrap.className="tablewrap comparison";
   for(const h of ["Field","This invoice","Matching invoice"])head.append(el("th",h));table.append(head);
   for(const [k,label] of Object.entries({vendor:"Supplier",number:"Invoice number",date:"Invoice date",total:"Amount",hash:"File SHA-256"})){
    const value=r=>k==="hash"?(r.hash||"Original unavailable"):k==="total"?[r.data.currency,r.data.total].join(" "):r.data[k];
    const row=el("tr");for(const val of [label,value({...current,data}),value(m.prior)])row.append(el("td",val||"—"));table.append(row);
   }
   wrap.append(table);box.append(wrap);
   if(!locked&&!m.exact){
    for(const [action,title] of [["confirm","Confirm duplicate"],["dismiss","Dismiss match"]]){
     const button=el("button",title);button.disabled=saving||dirty;button.onclick=()=>save(action,{priorId:m.prior.id,signature:m.signature});box.append(button);
    }
   }
  }
  if(issues.length){const ul=el("ul");for(const message of issues)ul.append(el("li",message));box.append(ul);}else box.append(el("p","Required fields and arithmetic checks passed."));
 }
 $("state").textContent=rejected?"Rejected":locked?"Approved":match?"Possible duplicate":issues.length?"Needs review":"Ready for review";
 $("state").className="tag "+(issues.length||match?"warn":"ok");
 $("approvalHint").textContent=rejected?"Approval blocked. This invoice is recorded as rejected.":locked?"Saved in Invoice history.":dirty?"You have unsaved edits.": "Compare the fields with the original before approving.";
 $("approve").disabled=saving||locked||Boolean(match||issues.length);$("draft").disabled=saving||locked||!dirty;
}
async function save(action,extra={}){
 if(saving||!current||locked)return;const record=current;saving=true;checks();
 try{const updated=await patch(record,action,{data:structuredClone(data),...extra});await refresh();if(current===record)openRecord(records.find(r=>r.id===updated.id));status(updated.stage==="Rejected"?"Duplicate rejected.":action==="approve"?"Approval recorded.":action==="dismiss"?"Match dismissed. Approval still requires a separate decision.":"Changes saved.");}
 catch(e){
  if(e.status===409)await refresh().catch(()=>{});
  status(e.message);
 }
 finally{saving=false;if(data)checks();}
}
function readLegacy(){
 const request=indexedDB.open("invoice-desk-v1",1);
 request.onupgradeneeded=()=>request.result.createObjectStore("records",{keyPath:"id",autoIncrement:true});
 request.onsuccess=()=>{const db=request.result;const q=db.transaction("records").objectStore("records").getAll();q.onsuccess=async()=>{
  const rows=q.result;db.close();
  try{
   for(const row of rows){
    if(!records.some(r=>r.legacy&&r.at===row.at&&r.data.number===row.data.number))
     await api("/api/legacy",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(row)});
   }
   if(rows.length){await refresh();route();}
  }catch(e){status("Could not import earlier approvals. "+e.message);}
 };};
}
if(visitor){
 $("clerkWorkspace").hidden=false;
 if(!location.hash) location.replace("#upload");
}
lists();route();refresh().then(()=>{route();try{if(!visitor)readLegacy();}catch{}}).catch(e=>status(e.message));
