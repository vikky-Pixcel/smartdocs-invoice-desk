import { invoiceEndpoint } from "./supabase-config.mjs";
export const visitor = location.origin === "https://invoice-desk-khaki.vercel.app";
const keyName = "invoice-desk-submission-session";
let session = "";
function submissionSession() {
  if (session) return session;
  session = localStorage.getItem(keyName);
  if (!/^[a-f0-9]{64}$/.test(session || "")) {
    session = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2,"0")).join("");
    localStorage.setItem(keyName,session);
  }
  return session;
}
export function workspaceFetch(path,options={}) {
  if (!visitor) return fetch(path,options);
  const headers=new Headers(options.headers);
  headers.set("x-desk-session",submissionSession());
  return fetch(invoiceEndpoint+path,{...options,headers,credentials:"omit",cache:"no-store"});
}
