const backend = "https://civic-invoice-desk-vb26.hummingcypress4.chatgpt.site";
const remote = location.origin === "https://invoice-desk-khaki.vercel.app";
let popup, connected = false;
const pending = new Map();
const connect = document.querySelector("#connectWorkspace");
function disconnect() {
  connected = false;
  connect.hidden = false;
  for (const request of pending.values()) request.reject(Error("Workspace disconnected. Reconnect and check invoice history."));
  pending.clear();
}
if (remote) {
  connect.hidden = false;
  connect.onclick = () => {
    if (popup && !popup.closed) { popup.focus(); return; }
    popup = window.open(backend + "/connection.html", "_blank", "popup,width=540,height=420");
    document.querySelector("#message").textContent = popup
      ? "Complete the connection in the workspace window."
      : "Allow the workspace window to open, then select Connect private workspace again.";
  };
  setInterval(() => { if (popup?.closed) { popup = null; disconnect(); } }, 1000);
  window.addEventListener("message", event => {
    if (event.origin !== backend || !popup || event.source !== popup) return;
    const data = event.data;
    if (data?.type === "invoice-hello") popup.postMessage({type:"invoice-pair"}, backend);
    if (data?.type === "invoice-ready") {
      connected = true;
      connect.hidden = true;
      window.dispatchEvent(new Event("workspaceconnected"));
    }
    if (data?.type === "invoice-response") {
      const request = pending.get(data.id);
      if (!request) return;
      pending.delete(data.id);
      request.resolve(new Response(data.body, {status:data.status}));
    }
  });
}
export function originalUrl(path) {
  return remote ? backend + path : path;
}
export async function workspaceFetch(path, options = {}) {
  if (!remote) return fetch(path, options);
  if (!connected || !popup || popup.closed) throw Error("Connect your private workspace to view or upload invoices.");
  const id = crypto.randomUUID();
  const message = {type:"invoice-request", id, path, method:options.method || "GET"};
  if (options.body instanceof FormData) message.file = options.body.get("file");
  else if (options.body !== undefined) message.json = options.body;
  return new Promise((resolve,reject) => {
    const timeout = setTimeout(() => { pending.delete(id); reject(Error("Workspace timed out. Check invoice history before retrying.")); }, 60000);
    pending.set(id, {resolve:r=>{clearTimeout(timeout);resolve(r);}, reject:e=>{clearTimeout(timeout);reject(e);}});
    popup.postMessage(message, backend);
  });
}
