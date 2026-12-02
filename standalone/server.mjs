import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,scryptSync,timingSafeEqual,createHash,randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync,existsSync,statSync} from 'node:fs';
import {resolve,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(fileURLToPath(new URL('./public',import.meta.url)));
const data=resolve(process.env.DATA_DIR||'data');mkdirSync(data,{recursive:true});
const db=new DatabaseSync(resolve(data,'wallet.sqlite'));db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,salt TEXT NOT NULL,password TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS products(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),data TEXT NOT NULL,deleted INTEGER NOT NULL DEFAULT 0,updated TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS products_owner ON products(owner);
CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),product TEXT NOT NULL REFERENCES products(id),name TEXT NOT NULL,kind TEXT NOT NULL,mime TEXT NOT NULL,size INTEGER NOT NULL,content BLOB NOT NULL);
CREATE INDEX IF NOT EXISTS documents_owner ON documents(owner);
CREATE TABLE IF NOT EXISTS preferences(owner TEXT PRIMARY KEY REFERENCES users(id),data TEXT NOT NULL);`);
const all=(s,...a)=>db.prepare(s).all(...a),one=(s,...a)=>db.prepare(s).get(...a),run=(s,...a)=>db.prepare(s).run(...a);
const sha=s=>createHash('sha256').update(s).digest('hex');const maxFile=20*1024*1024;
const cookieName='wallet_session';const age=7*86400;
const send=(res,status,obj,headers={})=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers});res.end(JSON.stringify(obj))};
const fail=(message,status=400)=>Object.assign(Error(message),{status});
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
function validate(p){
 if(!p||typeof p.name!=='string'||!p.name.trim()||p.name.length>160||typeof p.brand!=='string'||!p.brand.trim()||p.brand.length>120)throw fail('Enter a product name and brand.');
 if(!date(p.purchase)||!Array.isArray(p.coverages)||!p.coverages.length||p.coverages.length>30)throw fail('Add a purchase date and at least one coverage period.');
 for(const c of p.coverages)if(!c||!date(c.start)||!date(c.end)||c.end<c.start||c.start<p.purchase||typeof c.name!=='string'||!c.name.trim()||c.name.length>120||!['Warranty','Guarantee','Extended warranty'].includes(c.type))throw fail('Check the coverage name, type and dates.');
 if(p.price!==''&&p.price!=null&&(!Number.isFinite(Number(p.price))||Number(p.price)<0))throw fail('Enter a valid purchase amount.');
 for(const k of ['serial','seller','notes','category','model','support'])if(p[k]!=null&&(typeof p[k]!=='string'||p[k].length>5000))throw fail('Invalid product details.');
 if(p.claims!=null&&(!Array.isArray(p.claims)||p.claims.some(c=>!c||typeof c.id!=='string'||!date(c.date)||typeof c.issue!=='string'||!c.issue.trim()||c.issue.length>3000||!['Submitted','In progress','Resolved','Rejected'].includes(c.status))))throw fail('Check the claim details.');
 if(JSON.stringify(p).length>100000)throw fail('Product details are too long.');
 return {...p,name:p.name.trim(),brand:p.brand.trim()};
}
function typeOf(b){if(b.subarray(0,5).toString()==='%PDF-')return'application/pdf';if(b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return'image/png';if(b[0]===255&&b[1]===216&&b[2]===255)return'image/jpeg';if(b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP')return'image/webp';return null}
async function body(req,limit=256*1024){const parts=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>limit)throw fail('The upload is too large.',413);parts.push(chunk)}return Buffer.concat(parts)}
async function jsonBody(req){try{return JSON.parse((await body(req)).toString())}catch(e){if(e.status)throw e;throw fail('The request could not be read.')}}
function auth(req){const token=(req.headers.cookie||'').match(/(?:^|; )wallet_session=([a-f0-9]{64})(?:;|$)/)?.[1];if(!token)return null;const session=one('SELECT owner FROM sessions WHERE token=? AND expires>?',sha(token),Date.now());if(!session)return null;return one('SELECT id,email,name FROM users WHERE id=?',session.owner)}
const attempts=new Map();
const server=createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');res.setHeader('X-Frame-Options','DENY');
 const u=new URL(req.url,'http://localhost');const path=u.pathname;const post=req.method==='POST';
 try{
 if(req.method!=='GET'&&!post)throw fail('Method not allowed.',405);
 if(post){const origin=process.env.RENDER_EXTERNAL_URL||process.env.PUBLIC_ORIGIN||`${req.socket.encrypted?'https':'http'}://${req.headers.host}`;if(req.headers['sec-fetch-site']==='cross-site'||(req.headers.origin&&req.headers.origin!==origin))throw fail('Please use the form on this website.',403)}
 if(path==='/api/config')return send(res,200,{storageMode:process.env.STORAGE_MODE||'local'});
 if(path==='/health')return send(res,200,{ok:!!one('SELECT 1')});
 if(path==='/api/auth/signup'||path==='/api/auth/login'){
  if(!post)throw fail('Method not allowed.',405);
  const b=await jsonBody(req),email=String(b.email||'').trim().toLowerCase(),password=String(b.password||''),name=String(b.name||'').trim().slice(0,120);
  const ip=req.headers['x-forwarded-for']||req.socket.remoteAddress,now=Date.now();for(const[k,v]of attempts)if(v.until<now)attempts.delete(k);const a=attempts.get(ip)||{count:0,until:now+60000};a.count++;attempts.set(ip,a);if(a.count>15)throw fail('Please try again in a minute.',429);
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||password.length<10||password.length>128)throw fail('Use a valid email and a password with 10 to 128 characters.');
  let user=one('SELECT * FROM users WHERE email=?',email);const salt=user?.salt||randomBytes(16).toString('hex');const key=scryptSync(password,salt,64);
  if(path.endsWith('signup')){if(!name)throw fail('Enter your name.');if(user)throw fail('Could not create an account with that email.',409);const id=randomUUID();run('INSERT INTO users VALUES(?,?,?,?,?)',id,email,name,salt,key.toString('hex'));user={id,email,name};}
  else if(!user||!timingSafeEqual(key,Buffer.from(user.password,'hex')))throw fail('Email or password is incorrect.',401);
  const token=randomBytes(32).toString('hex');run('DELETE FROM sessions WHERE expires<=?',now);run('INSERT INTO sessions VALUES(?,?,?)',sha(token),user.id,now+age*1000);
  return send(res,200,{ok:true},{'Set-Cookie':`${cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${process.env.NODE_ENV==='production'?'; Secure':''}`});
 }
 if(path==='/api/auth/logout'&&post){const token=(req.headers.cookie||'').match(/wallet_session=([a-f0-9]{64})/)?.[1];if(token)run('DELETE FROM sessions WHERE token=?',sha(token));return send(res,200,{ok:true},{'Set-Cookie':`${cookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${process.env.NODE_ENV==='production'?'; Secure':''}`})}
 if(path==='/api/wallet'){
  const user=auth(req);if(!user)throw fail('Sign in to open your personal wallet.',401);const owner=user.id;
  if(!post){if(u.searchParams.has('document')){const d=one('SELECT * FROM documents WHERE id=? AND owner=?',u.searchParams.get('document'),owner);if(!d)throw fail('Document not found.',404);const name=d.name.replace(/[^\w. -]/g,'_');res.writeHead(200,{'Content-Type':d.mime,'Content-Disposition':`${u.searchParams.has('download')?'attachment':'inline'}; filename="${name}"`,'Cache-Control':'private, no-store','Content-Security-Policy':"sandbox; default-src 'none'"});return res.end(Buffer.from(d.content))}
   const saved=one('SELECT data FROM preferences WHERE owner=?',owner);return send(res,200,{products:all('SELECT * FROM products WHERE owner=? ORDER BY updated DESC',owner).map(x=>({...JSON.parse(x.data),id:x.id,deleted:!!x.deleted})),documents:all('SELECT id,product,name,kind,mime,size FROM documents WHERE owner=?',owner),settings:saved?JSON.parse(saved.data):{displayName:user.name,phone:'',reminders:[30,15,7]},user:{email:user.email,name:user.name}})
  }
  if(u.searchParams.get('action')==='upload'){
   const bytes=await body(req,maxFile+131072);const f=await new Response(bytes,{headers:{'Content-Type':req.headers['content-type']||''}}).formData();const file=f.get('file'),product=String(f.get('product')||''),kind=String(f.get('kind')||'Other');
   if(!one('SELECT id FROM products WHERE id=? AND owner=? AND deleted=0',product,owner))throw fail('Product not found.',404);
   if(!(file instanceof File)||!file.size)throw fail('Choose a PDF or image.');if(file.size>maxFile)throw fail('Each file must be smaller than 20 MB.',413);if(!['Invoice','Warranty card','Guarantee card','Other'].includes(kind))throw fail('Choose a document type.');
   const content=Buffer.from(await file.arrayBuffer()),mime=typeOf(content);if(!mime)throw fail('Only PDF, JPEG, PNG and WebP files are accepted.');const id=randomUUID(),name=file.name.slice(0,200);run('INSERT INTO documents VALUES(?,?,?,?,?,?,?,?)',id,owner,product,name,kind,mime,content.length,content);return send(res,200,{id,product,name,kind,mime,size:content.length});
  }
  const b=await jsonBody(req);if(b.action==='save'){const p=validate(b.product),id=typeof p.id==='string'&&p.id.length<100?p.id:randomUUID();const existing=one('SELECT owner FROM products WHERE id=?',id);if(existing&&existing.owner!==owner)throw fail('Product not found.',404);run('INSERT INTO products VALUES(?,?,?,0,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated=excluded.updated WHERE owner=excluded.owner',id,owner,JSON.stringify({...p,id}),new Date().toISOString());return send(res,200,{id})}
  if(['trash','restore'].includes(b.action)){run('UPDATE products SET deleted=?,updated=? WHERE id=? AND owner=?',b.action==='trash'?1:0,new Date().toISOString(),String(b.id),owner);return send(res,200,{ok:true})}
  if(b.action==='settings'){const s=b.settings;if(!s||!Array.isArray(s.reminders)||s.reminders.some(x=>![30,15,7,1].includes(x))||typeof s.displayName!=='string'||s.displayName.length>120||typeof s.phone!=='string'||s.phone.length>30)throw fail('Check your settings.');run('INSERT INTO preferences VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET data=excluded.data',owner,JSON.stringify(s));return send(res,200,{ok:true})}throw fail('Unknown action.');
 }
 if(path.startsWith('/api/'))throw fail('Not found.',404);
 const file=resolve(root,'.'+decodeURIComponent(path));const safe=file===root||file.startsWith(root+'/');let target=safe&&existsSync(file)&&statSync(file).isFile()?file:null;if(path==='/'||path==='/index.html')target=resolve(root,'index.html');if(!target)throw fail('Page not found.',404);
 const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};res.writeHead(200,{'Content-Type':types[extname(target)]||'application/octet-stream','Cache-Control':path.startsWith('/assets/')?'public,max-age=31536000,immutable':'no-cache','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"});res.end(readFileSync(target));
 }catch(e){if(!e.status)console.error(e);send(res,e.status||500,{error:e.status?e.message:'Something went wrong. Please try again.'})}
});
server.listen(Number(process.env.PORT||3000),process.env.HOST||'0.0.0.0',()=>console.log('Warranty Wallet ready on port '+server.address().port));
