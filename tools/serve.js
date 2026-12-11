const http=require('http'),fs=require('fs'),path=require('path');const root=process.argv[2];
http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(root,p);
fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':f.endsWith('.json')?'application/json':'text/html; charset=utf-8'});r.end(d)})}).listen(8765);
