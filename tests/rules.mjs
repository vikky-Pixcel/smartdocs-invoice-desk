import assert from "node:assert/strict";
import {parseInvoice,inspect} from "../web/review.mjs";
const text = `Juniper Stationery
Invoice number: JS-104
Invoice date: 2026-11-30
Currency: INR
Description Qty Rate Amount
Paper 3 500.00 1500.00
Subtotal: 1500.00
Tax: 150.00
Total: 1650.00`;
const d=parseInvoice(text);
assert.deepEqual(inspect(d,[]).issues,[]);
for(const patch of [{date:"01/02/26"},{date:"2026-02-30"},{total:"1,65,0"},{subtotal:"1400"},{number:""},{items:[]}]){
 assert.ok(inspect({...d,...patch},[]).issues.length);
}
assert.ok(inspect({...d,number:"js 104"},[{data:d}]).match);
assert.equal(inspect({...d,vendor:"Different"},[{data:d}]).match,undefined);
assert.equal(parseInvoice(text.replace("Invoice number","Bill ID")).number,"");
console.log("10 rule checks passed.");
const metro = `INVOICE
Metro Water Works MW-2026-4472
Supplier invoice · DEMO DOCUMENT
Invoice date 30 Nov 2026 Bill to City Council (Demo) Reference INV-007
DESCRIPTION QTY UNIT PRICE AMOUNT
Water supply charges 1 ₹6,780 ₹6,780
Meter rental 1 ₹250 ₹250
Document subtotal ₹7,030
Tax ₹0
Total due ₹7,030
SYNTHETIC SAMPLE — NOT A REAL SUPPLIER INVOICE`;
const expected = {vendor:"Metro Water Works",number:"MW-2026-4472",date:"2026-11-30",due:"",currency:"INR",subtotal:"7,030",tax:"0",total:"7,030",items:[
 {description:"Water supply charges",qty:"1",rate:"6,780",amount:"6,780"},
 {description:"Meter rental",qty:"1",rate:"250",amount:"250"}]};
for (const source of [metro,metro.replaceAll("\n"," "),metro.replace("Works MW","Works\nMW")]) {
 assert.deepEqual(parseInvoice(source),expected);
 assert.deepEqual(inspect(parseInvoice(source),[]).issues,[]);
}
console.log("Metro Water Works layout checks passed.");
const brightline = `INVOICE
Invoice No: INV-2026-0417
Issue Date: December 2, 2026
Due Date: December 17, 2026 (Net 15)
From
Brightline Creative Studio
Portland, OR 97204
Bill To
Maple & Stone Furniture Co.
# Description Qty Unit Price Amount
1 Website redesign (5 pages) 1 $1,800.00 $1,800.00
2 SEO audit and recommendations report 1 $450.00 $450.00
3 Monthly hosting and maintenance 3 $35.00 $105.00
4 Stock photography licenses 4 $12.50 $50.00
5 Content writing (per 500 words) 6 $40.00 $240.00
Page 1 of 2
Summary
Subtotal $2,645.00
Sales Tax (8%) $211.60
Total Due $2,856.60`;
const b=parseInvoice(brightline);
assert.deepEqual([b.vendor,b.number,b.date,b.due,b.currency,b.subtotal,b.tax,b.total,b.items.length],["Brightline Creative Studio","INV-2026-0417","2026-12-02","2026-12-17","USD","2,645.00","211.60","2,856.60",5]);
assert.deepEqual(inspect(b,[]).issues,[]);
console.log("Two-page Brightline invoice passed.");
const parts=text.replace("2026-11-30","2026-2-3").replace("Paper 3 500.00 1500.00","10 mm bolts 1 1,23,456.00 1,23,456.00").replace("Subtotal: 1500.00","Sub  Total: 1,23,456.00").replace("Tax: 150.00","Tax: 0").replace("Total: 1650.00","Total: 1,23,456.00");
const parsed=parseInvoice(parts);
assert.equal(parsed.date,"2026-02-03");
assert.equal(parsed.items[0].description,"10 mm bolts");
assert.deepEqual(inspect(parsed,[]).issues,[]);
assert.equal(parseInvoice(parts.replace(/\nTotal:.*$/,"")).total,"");
assert.equal(b.items[0].description,"Website redesign (5 pages)");
console.log("Missing total, numeric descriptions, Indian amounts and ISO date variants passed.");
