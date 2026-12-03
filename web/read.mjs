import * as pdfjs from "./vendor/pdf.min.mjs";
pdfjs.GlobalWorkerOptions.workerSrc=new URL("./vendor/pdf.worker.min.mjs",import.meta.url).href;
export function linesFromPdf(items){
 const rows=[];
 for(const item of items){
  if(!item.str?.trim())continue;
  const [, , , ,x,y]=item.transform;
  let row=rows.find(r=>Math.abs(r.y-y)<2);
  if(!row){row={y,parts:[]};rows.push(row);}
  row.parts.push({x,text:item.str});
 }
 return rows.sort((a,b)=>b.y-a.y).map(r=>r.parts.sort((a,b)=>a.x-b.x).map(p=>p.text).join(" ")).join("\n");
}
export async function readInvoice(file,show,status,{extract=true}={}){
 if(file.size>10*1024*1024)throw Error("Choose a file smaller than 10 MB.");
 const base=new URL("./vendor/",import.meta.url).href;
 let worker,pdf;
 async function recognize(canvas){
  status("Reading scanned text on this device…");
  worker??=await Tesseract.createWorker("eng",1,{workerPath:base+"worker.min.js",workerBlobURL:false,corePath:base+"tesseract-core-lstm.js",langPath:base,cacheMethod:"none"});
  return (await worker.recognize(canvas)).data.text;
 }
 const pages=[];
 try{
  if(file.type==="application/pdf"||/\.pdf$/i.test(file.name)){
   pdf=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,useSystemFonts:true}).promise;
   if(pdf.numPages>8)throw Error("This demo supports up to eight pages per invoice.");
   for(let i=1;i<=pdf.numPages;i++){
    status("Reading page "+i+" of "+pdf.numPages+"…");
    const page=await pdf.getPage(i), unit=page.getViewport({scale:1});
    const view=page.getViewport({scale:Math.min(2,1800/Math.max(unit.width,unit.height))});
    const canvas=document.createElement("canvas");canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
    await page.render({canvasContext:canvas.getContext("2d"),viewport:view}).promise;
    canvas.setAttribute("aria-label","Invoice page "+i);show(canvas);
    if(!extract)continue;
    const embedded=linesFromPdf((await page.getTextContent()).items);
    pages.push(embedded.trim().length>=30?embedded:await recognize(canvas));
   }
  }else{
   if(!/\.(png|jpe?g)$/i.test(file.name)&&!["image/jpeg","image/png"].includes(file.type))throw Error("Choose a PDF, PNG or JPEG file.");
   const bitmap=await createImageBitmap(file);
   const scale=Math.min(1,2400/Math.max(bitmap.width,bitmap.height));
   const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
   canvas.getContext("2d").drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();canvas.setAttribute("aria-label","Scanned invoice");show(canvas);
   if(extract)pages.push(await recognize(canvas));
  }
  return pages.join("\n");
 }finally{if(worker)await worker.terminate();if(pdf)await pdf.destroy();}
}
