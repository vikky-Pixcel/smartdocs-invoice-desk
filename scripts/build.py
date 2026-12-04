from pathlib import Path
import base64,gzip,json,mimetypes
root=Path('web');assets={}
for f in root.rglob('*'):
 if f.is_file():
  typ={'.mjs':'text/javascript','.wasm':'application/wasm','.gz':'application/octet-stream'}.get(f.suffix,mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
  assets['/'+f.relative_to(root).as_posix()]=[typ,base64.b64encode(gzip.compress(f.read_bytes(),mtime=0)).decode()]
code=root.joinpath('review.mjs').read_text().replace('export ','')+'\n'+Path('server/worker.mjs').read_text()
code+='\n'+Path('server/supabase-proxy.mjs').read_text()+'\n'
code+='\nconst assets='+json.dumps(assets,separators=(',',':'))+';\n'+'''function serveAsset(path){
 const entry=assets[path==="/" ? "/index.html" : path];if(!entry)return new Response("Page not found",{status:404});
 const bytes=Uint8Array.from(atob(entry[1]),c=>c.charCodeAt(0));
 return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),{headers:{"Content-Type":entry[0],"Cache-Control":"no-cache","Content-Security-Policy":"connect-src 'self' blob: data:"}});
}'''
out=Path('dist/server/index.js');out.parent.mkdir(parents=True,exist_ok=True);out.write_text(code)
