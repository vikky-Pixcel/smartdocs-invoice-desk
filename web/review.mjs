export const fields = {vendor:"Vendor",number:"Invoice number",date:"Invoice date",due:"Due date",currency:"Currency",subtotal:"Subtotal",tax:"Tax",total:"Invoice total"};
export const columns = {description:"Description",qty:"Qty",rate:"Unit price",amount:"Amount"};
const digits = String.raw`\d[\d,]*(?:\.\d+)?`;
const money = String.raw`(?:(?:INR|USD|GBP|EUR|Rs\.?)\s*|[₹$£€]\s*)?(${digits})`;
const dateToken = String.raw`(?:[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[ /.-][A-Za-z]{3,9}[ /.-]\d{4}|\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4})`;
function invoiceDate(header, label) {
  const value = header.match(new RegExp(String.raw`\b(?:${label})\s*:?\s*(${dateToken})\b`, "i"))?.[1] || "";
  const iso=value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if(iso)return [iso[1],iso[2].padStart(2,"0"),iso[3].padStart(2,"0")].join("-");
  const us = value.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  const normalized = us ? [us[2],us[1],us[3]].join(" ") : value;
  const named = normalized.match(/^(\d{1,2})[ /.-]([A-Za-z]+)[ /.-](\d{4})$/);
  if (!named) return value;
  const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
  const month = months.indexOf(named[2].slice(0,3).toLowerCase()) + 1;
  return month ? [named[3],String(month).padStart(2,"0"),named[1].padStart(2,"0")].join("-") : value;
}
export function parseInvoice(text) {
  const clean = text.replace(/^\s*Page\s+\d+\s+of\s+\d+\s*$/gim,"").replace(/^\s*Summary\s*$/gim,"").replace(/\u00a0/g," ").trim();
  const tableHeader = /\b(?:description|item name|item description|particulars|service description|item)\s+(?:qty|quantity)\s+(?:unit\s+(?:price|rate)|price|rate)\s+(?:amount|total)\b/i;
  const heading = tableHeader.exec(clean);
  const numberedRows=heading && /(?:^|\n)[ \t]*(?:#|s\.?\s*no\.?|sr\.?\s*no\.?)[ \t]*$/i.test(clean.slice(0,heading.index));
  const header = heading ? clean.slice(0, heading.index) : clean;
  const prefix = header.split(/\b(?:supplier invoice|invoice\s*(?:number|no\.|date|#)|issue date|bill to|reference|due date|currency)\b/i)[0];
  const title = prefix.replace(/^\s*(?:tax\s+)?invoice\b\s*/i,"").replace(/\s+\b(?:tax\s+)?invoice\s*$/i,"").trim();
  const titleId = title.match(/(?:^|\s)([A-Za-z0-9]+(?:[-/][A-Za-z0-9]+)+)$/);
  const bareNumber = titleId && !title.includes(":") && /\d/.test(titleId[1]) ? titleId[1] : "";
  const firstLine = (bareNumber ? title.slice(0,titleId.index) : title).trim().split(/\r?\n/)[0].trim();
  const vendor = header.match(/^(?:vendor|supplier|from)(?:[ \t]*:[ \t]*|[ \t]*\n[ \t]*)([^\n]+)/im)?.[1]?.trim() ||
    (firstLine && !/[:]|^invoice\b/i.test(firstLine) ? firstLine : "");
  const number = header.match(/\binvoice\s*(?:number\b|no\b\.?|#)[ \t]*[:#-]?[ \t]*([A-Z0-9][\w./-]*\d[\w./-]*|\d[\w./-]*)\b/i)?.[1] || bareNumber;
  const body = heading ? clean.slice(heading.index + heading[0].length) : "";
  const summaryStart = /\b(?:(?:document\s+)?sub\s*total|tax|gst|vat|grand total|total due|invoice total|amount due|total)\s*[:=-]?\s*(?=(?:INR|USD|GBP|EUR|Rs\.?|[₹£€$])?\s*\d)/i.exec(body);
  const table = summaryStart ? body.slice(0,summaryStart.index) : body;
  const summary = summaryStart ? body.slice(summaryStart.index) : clean;
  const compactSummary=summary.replace(/sub\s+total/gi,"subtotal");
  const sum = label => compactSummary.match(new RegExp(String.raw`\b(?:${label})\s*[:=-]?\s*${money}(?=\s|$)`,"i"))?.[1] || "";
  const items = [];
  const row = new RegExp(String.raw`(.+?)\s+(${digits})\s+${money}\s+${money}(?=\s|$)`,"gs");
  let end = 0;
  for (const match of table.matchAll(row)) {
    const description=match[1].trim().replace(/\s+/g," ");
    items.push({description:numberedRows?description.replace(/^\d+[.)]?\s+/,""):description,qty:match[2],rate:match[3],amount:match[4]});
    end = match.index + match[0].length;
  }
  const remainder = table.slice(end).trim();
  if (remainder) items.push({description:remainder,qty:"",rate:"",amount:""});
  const code = clean.match(/\b(INR|USD|GBP|EUR)\b/i)?.[1]?.toUpperCase();
  const symbols = [...new Set(clean.match(/[₹£€]/g) || [])];
  const currency = code || (/\$/.test(clean) && /\b(?:OR|TX|CA|NY|WA|FL|USA|United States)\s+\d{5}\b/i.test(clean) ? "USD" : "") || (symbols.length===1 ? ({"₹":"INR","£":"GBP","€":"EUR"})[symbols[0]] : "");
  return {vendor,number,date:invoiceDate(header,"invoice date|issue date") || invoiceDate(header.replace(/due date/ig,"due"),"date"),
    due:invoiceDate(header,"due date"),currency,subtotal:sum("sub\\s*total"),tax:sum("(?:sales\\s+)?(?:tax|gst|vat)(?:\\s*\\([0-9.]+%\\))?"),
    total:sum("grand total|invoice total|total due|amount due|total"),items};
}
function amount(v) {
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,2})?$/.test(String(v).trim()))return NaN;
  const n=Math.round(Number(String(v).replaceAll(",",""))*100);
  return Number.isSafeInteger(n)?n:NaN;
}
const key=s=>String(s).normalize("NFKC").toUpperCase().replace(/[\s.\-]+/g,"");
function validDate(s){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
 const d=new Date(s+"T00:00:00Z");return Number.isFinite(+d)&&d.toISOString().startsWith(s);
}
export function inspect(d,history){
 const issues=[];
 for(const k of ["vendor","number"])if(!d[k].trim())issues.push("Enter the "+fields[k].toLowerCase()+" from the source.");
 for(const k of ["date","due"])if((k==="date"||d[k])&&!validDate(d[k]))issues.push("Verify "+fields[k].toLowerCase()+" and enter YYYY-MM-DD.");
 if(validDate(d.date)&&validDate(d.due)&&d.due<d.date)issues.push("Due date precedes the invoice date.");
 if(!["INR","USD","EUR","GBP"].includes(d.currency.trim().toUpperCase()))issues.push("Confirm the currency (INR, USD, EUR or GBP).");
 const s=amount(d.subtotal),t=amount(d.tax),g=amount(d.total);
 if(![s,t,g].every(Number.isFinite))issues.push("Check subtotal, tax and invoice total. Enter 0 for verified zero tax.");
 else if(s+t!==g)issues.push("Subtotal + tax = "+((s+t)/100).toFixed(2)+". Printed total = "+(g/100).toFixed(2)+". Difference = "+(Math.abs(g-s-t)/100).toFixed(2)+".");
 if(!d.items.length)issues.push("Add the line items shown on the invoice.");
 let sum=0;
 for(const [i,r] of d.items.entries()){
  const q=/^\d+(?:\.\d{1,3})?$/.test(r.qty)?Number(r.qty):NaN,rate=amount(r.rate),a=amount(r.amount);sum+=a;
  if(!r.description.trim()||!(q>0)||![rate,a].every(Number.isFinite)||Math.round(q*rate)!==a)issues.push("Check description, quantity × unit price and amount on line "+(i+1)+".");
 }
 if(d.items.length&&Number.isFinite(sum)&&Number.isFinite(s)&&sum!==s)issues.push("Line amounts add to "+(sum/100).toFixed(2)+" and differ from the subtotal.");
 const match=history.find(h=>key(d.number)&&key(d.vendor)&&key(h.data.number)===key(d.number)&&key(h.data.vendor)===key(d.vendor));
 return {issues,match};
}

function matchingFields(data){
 return [data.vendor,data.number,data.date,data.currency,data.total].map(v=>String(v||"").trim().toUpperCase());
}
function similarNumber(a,b){
 if(Math.min(a.length,b.length)<4||Math.abs(a.length-b.length)>1)return false;
 let i=0;while(i<a.length&&a[i]===b[i])i++;
 if(a.length===b.length)return a.slice(i+1)===b.slice(i+1) ||
  (a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2));
 return a.length>b.length?a.slice(i+1)===b.slice(i):a.slice(i)===b.slice(i+1);
}
export function duplicateMatches(record,history){
 const found=[];
 const position=history.findIndex(x=>x.id===record.id);
 const textWords=s=>new Set((s||"").toLowerCase().match(/[\p{L}\d]+/gu)||[]);
 const words=textWords(record.raw);
 for(const [index,prior] of history.entries()){
  if(prior.id===record.id)continue;
  // Check earlier submissions; a later rejected copy must never disqualify its original.
  if(prior.stage!=="Approved" && position>=0 && index>position)continue;
  const a=record.data,b=prior.data,supplier=key(a.vendor),sameSupplier=supplier&&supplier===key(b.vendor);
  const num=a.number.trim().toUpperCase(),other=b.number.trim().toUpperCase();
  const hash=record.hash&&record.hash===prior.hash;
  const exact=Boolean(hash||(sameSupplier&&num&&num===other));
  const reasons=[];
  if(hash)reasons.push("Identical file (SHA-256)");
  if(sameSupplier&&num&&num===other)reasons.push("Same supplier and invoice number");
  if(!exact&&sameSupplier){
   if(key(num)&&similarNumber(key(num),key(other)))reasons.push("Similar invoice numbers");
   if(a.currency&&a.currency===b.currency&&amount(a.total)===amount(b.total)&&validDate(a.date)&&validDate(b.date)&&Math.abs(Date.parse(a.date)-Date.parse(b.date))<=7*86400000)reasons.push("Same amount and supplier within seven days");
  }
  if(!exact&&words.size>=15&&a.currency&&a.currency===b.currency&&amount(a.total)===amount(b.total)){
   const previous=textWords(prior.raw);
   const overlap=[...words].filter(word=>previous.has(word)).length;
   if(overlap/(words.size+previous.size-overlap)>=0.85)reasons.push("Similar extracted text and amount (possible re-scan)");
  }
  if(!reasons.length)continue;
  const signature=JSON.stringify([matchingFields(a),matchingFields(b)]);
  if(!exact&&record.dismissed?.[prior.id]===signature)continue;
  found.push({prior,exact,reasons,signature});
 }
 return found.sort((a,b)=>Number(b.exact)-Number(a.exact));
}
