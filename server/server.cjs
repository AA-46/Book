'use strict';
const http=require('node:http'), fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),rooms=new Map();
const port=Number(process.env.PORT||8787),host=process.env.HOST||'0.0.0.0';
const allow=(process.env.ALLOWED_ORIGINS||'*').split(',').map(s=>s.trim());
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.png':'image/png','.txt':'text/plain; charset=utf-8','.json':'application/json'};
const now=()=>Date.now();
function clean(){const t=now();for(const[k,r]of rooms){for(const[id,p]of r)if(t-p.seen>12000)r.delete(id);if(!r.size)rooms.delete(k);}}
function valid(s){return s&&typeof s.id==='string'&&s.id.length<=100&&typeof s.reader==='string'&&s.reader.length>0&&s.reader.length<=36&&/^#[a-f\d]{6}$/i.test(s.color||'')&&typeof s.page==='string'&&s.page.length<80&&typeof s.title==='string'&&s.title.length<150&&s.position&&[-1,0,1].includes(s.position.side)&&Number.isFinite(s.position.x)&&Number.isFinite(s.position.y)&&s.position.x>=0&&s.position.x<=1&&s.position.y>=0&&s.position.y<=1;}
function createServer(){return http.createServer((req,res)=>{
 const origin=req.headers.origin||'',allowed=!origin||allow.includes('*')||allow.includes(origin);
 if(!allowed){res.writeHead(403);res.end('Origin not allowed');return;}
 res.setHeader('Access-Control-Allow-Origin',allow.includes('*')?'*':origin||allow[0]);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Methods','POST,GET,OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','no-store');
 const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));};
 if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
 if(req.url==='/health'){send(200,{ok:true});return;}
 if(req.url==='/api/presence'&&req.method==='POST'){
  let data='',tooBig=false;req.on('data',c=>{if(tooBig)return;data+=c;if(data.length>8000&&!tooBig){tooBig=true;send(413,{error:'payload too large'});}});
  req.on('end',()=>{if(tooBig)return;try{const input=JSON.parse(data);if(typeof input.room!=='string'||input.room.length<1||input.room.length>60||!valid(input.state)){send(400,{error:'invalid presence'});return;}clean();let room=rooms.get(input.room);if(!room){if(rooms.size>=128){send(503,{error:'room limit'});return;}room=new Map();rooms.set(input.room,room);}if(!room.has(input.state.id)&&room.size>=64){send(429,{error:'room full'});return;}
   const s=input.state;room.set(s.id,{id:s.id,reader:s.reader,color:s.color,page:s.page,title:s.title,position:{side:s.position.side,x:s.position.x,y:s.position.y},torch:Boolean(s.torch),seen:now()});send(200,{peers:[...room.values()].filter(p=>p.id!==s.id)});
  }catch{send(400,{error:'invalid json'});}});return;
 }
 if(!['GET','HEAD'].includes(req.method)){send(405,{error:'method not allowed'});return;}
 let file;
 // Resolve and validate within the static root; the server directory is never public.
 try{const u=new URL(req.url,'http://localhost');const name=decodeURIComponent(u.pathname);if(name.split(/[\\/]/).some(s=>s.startsWith('.'))){send(403,{error:'forbidden'});return;}file=path.resolve(root,'.'+(name==='/'?'/index.html':name));if(!file.startsWith(root+path.sep)||file.startsWith(path.join(root,'server')+path.sep)||file===path.join(root,'server')){send(403,{error:'forbidden'});return;}const stat=fs.statSync(file);if(!stat.isFile())throw Error();res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});if(req.method==='HEAD'){res.end();return;}fs.createReadStream(file).pipe(res);}catch{send(404,{error:'not found'});}
 });}
if(require.main===module)createServer().listen(port,host,()=>console.log(`Book and presence: http://localhost:${port}`));
module.exports={createServer};
