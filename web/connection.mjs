// Keep invoice API requests on the signed-in backend origin.
const frontend = "https://invoice-desk-khaki.vercel.app";
const backend = "https://civic-invoice-desk-vb26.hummingcypress4.chatgpt.site";
const parentWindow = window.opener;
const notice = document.querySelector("#notice");
const allow = document.querySelector("#allow");
let connected = false;
allow.disabled = true;
function allowed(method, path) {
  if (path === "/api/desk") return method === "GET";
  if (path === "/api/legacy") return method === "POST";
  if (/^\/api\/invoices\/[a-f0-9-]{36}$/.test(path)) return ["POST", "PATCH"].includes(method);
  return method === "GET" && /^\/api\/invoices\/[a-f0-9-]{36}\/file$/.test(path);
}
if (parentWindow && location.origin === backend) {
  parentWindow.postMessage({type:"invoice-hello"}, frontend);
  window.addEventListener("message", async event => {
    if (event.origin !== frontend || event.source !== parentWindow) return;
    if (event.data?.type === "invoice-pair") { allow.disabled = false; return; }
    if (!connected || event.data?.type !== "invoice-request") return;
    const {id, path, method, file, json} = event.data;
    if (!allowed(method, path)) return;
    try {
      const options = {method, cache:"no-store", redirect:"error"};
      if (file instanceof File) {
        options.body = new FormData();
        options.body.append("file", file);
      } else if (json !== undefined) {
        options.headers = {"Content-Type":"application/json"};
        options.body = json;
      }
      const response = await fetch(path, options);
      const body = await response.blob();
      parentWindow.postMessage({type:"invoice-response", id, body, status:response.status}, frontend);
    } catch {
      parentWindow.postMessage({type:"invoice-response", id, status:503}, frontend);
    }
  });
  allow.onclick = () => {
    connected = true;
    allow.hidden = true;
    notice.textContent = "Connected. Return to Invoice Desk and keep this window open while you work.";
    parentWindow.postMessage({type:"invoice-ready"}, frontend);
    parentWindow.focus();
  };
} else {
  notice.textContent = "Open Invoice Desk on Vercel and select Connect private workspace.";
}
