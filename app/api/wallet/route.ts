import { env } from 'cloudflare:workers';
import { getChatGPTUser } from '../../chatgpt-auth';
export const dynamic = 'force-dynamic';
const json = (x: unknown, status=200) => Response.json(x,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const validDate=(s: unknown):s is string=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
function validate(p:any) {
 if(!p||typeof p.name!=='string'||!p.name.trim()||p.name.length>160||typeof p.brand!=='string'||!p.brand.trim()||p.brand.length>120) throw Error('Enter a product name and brand.');
 if(!validDate(p.purchase)||!Array.isArray(p.coverages)||!p.coverages.length||p.coverages.length>30) throw Error('Add a purchase date and at least one coverage period.');
 for(const c of p.coverages) if(!c||!validDate(c.start)||!validDate(c.end)||c.end<c.start||c.start<p.purchase||typeof c.name!=='string'||!c.name.trim()||c.name.length>120||!['Warranty','Guarantee','Extended warranty'].includes(c.type)) throw Error('Check the coverage name, type and dates. Coverage cannot start before purchase.');
 if(p.price!==''&&p.price!=null&&(!Number.isFinite(Number(p.price))||Number(p.price)<0))throw Error('Purchase amount must be a positive number.');
 if(JSON.stringify(p).length>100000) throw Error('Product details are too long.');
 for(const k of ['serial','seller','notes','category','model','support'])if(p[k]!=null&&(typeof p[k]!=='string'||p[k].length>5000))throw Error('Invalid product details.');
 if(p.claims!=null&&(!Array.isArray(p.claims)||p.claims.some((c:any)=>!c||typeof c.id!=='string'||!validDate(c.date)||typeof c.issue!=='string'||!c.issue.trim()||c.issue.length>3000||!['Submitted','In progress','Resolved','Rejected'].includes(c.status))))throw Error('Check the claim details.');
 return {...p,name:p.name.trim(),brand:p.brand.trim()};
}
function mime(bytes:Uint8Array){
 const ascii=(a:number,b:number)=>String.fromCharCode(...bytes.slice(a,b));
 if(ascii(0,5)==='%PDF-')return 'application/pdf';
 if([137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))return 'image/png';
 if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
 if(ascii(0,4)==='RIFF'&&ascii(8,12)==='WEBP')return 'image/webp';
 return null;
}
export async function GET(req:Request){
 try{
 const user=await getChatGPTUser();if(!user)return json({error:'Sign in to open your personal wallet.'},401);
 const db=env.DB!; const owner=user.userId;const u=new URL(req.url);
 if(u.searchParams.has('document')){
  const d:any=await db.prepare('SELECT * FROM documents WHERE id=? AND owner=?').bind(u.searchParams.get('document'),owner).first();
  if(!d)return json({error:'Document not found.'},404);
  const item=await env.BUCKET!.get(d.key);if(!item)return json({error:'Document is unavailable.'},404);
  const download=u.searchParams.has('download');const safe=d.name.replace(/[^\w. -]/g,'_');
  return new Response(item.body,{headers:{'Content-Type':d.mime,'Content-Disposition':`${download?'attachment':'inline'}; filename="${safe}"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'"}});
 }
 const [p,d,s]=await Promise.all([db.prepare('SELECT * FROM products WHERE owner=? ORDER BY updated DESC').bind(owner).all(),db.prepare('SELECT id,product,name,kind,mime,size FROM documents WHERE owner=?').bind(owner).all(),db.prepare('SELECT data FROM preferences WHERE owner=?').bind(owner).first()]);
 return json({products:p.results.map((x:any)=>({...JSON.parse(x.data),id:x.id,deleted:!!x.deleted})),documents:d.results,settings:s?JSON.parse((s as any).data):{reminders:[30,15,7],displayName:user.fullName||'',phone:''},user:{email:user.email,name:user.fullName||''}});
 }catch(e){console.error('Wallet read failed',e);return json({error:'Could not load your wallet. Please try again.'},500);}
}
export async function POST(req:Request){
 const u=new URL(req.url);
 if(req.headers.get('sec-fetch-site')==='cross-site'||(req.headers.get('origin')&&req.headers.get('origin')!==u.origin))return json({error:'Please use the form on this website.'},403);
 const user=await getChatGPTUser();if(!user)return json({error:'Sign in to save your wallet.'},401);
 const owner=user.userId,db=env.DB!;
 try{
 if(u.searchParams.get('action')==='upload'){
  if(Number(req.headers.get('content-length')||0)>21*1024*1024)return json({error:'Use a file smaller than 20 MB.'},413);
  const form=await req.formData(), file=form.get('file'), product=String(form.get('product')||''),kind=String(form.get('kind')||'Other');
  if(!['Invoice','Warranty card','Guarantee card','Other'].includes(kind))throw Error('Choose a document type.');
  if(!await db.prepare('SELECT id FROM products WHERE id=? AND owner=? AND deleted=0').bind(product,owner).first())return json({error:'Product not found.'},404);
  if(!(file instanceof File)||!file.size)throw Error('Choose a PDF or image.');if(file.size>20*1024*1024)return json({error:'Use a file smaller than 20 MB.'},413);
  const bytes=new Uint8Array(await file.arrayBuffer()),type=mime(bytes);if(!type)throw Error('Only PDF, JPEG, PNG and WebP files are accepted.');
  const id=crypto.randomUUID(),key=owner+'/'+id;
  await env.BUCKET!.put(key,bytes,{httpMetadata:{contentType:type}});
  try{await db.prepare('INSERT INTO documents(id,owner,product,name,kind,mime,size,key) VALUES(?,?,?,?,?,?,?,?)').bind(id,owner,product,file.name.slice(0,200),kind,type,file.size,key).run();}catch(e){await env.BUCKET!.delete(key);throw e;}
  return json({id,product,name:file.name.slice(0,200),kind,mime:type,size:file.size});
 }
 const body:any=await req.json();const action=body.action;
 if(action==='save'){
  const p=validate(body.product);const id=typeof p.id==='string'&&p.id.length<100?p.id:crypto.randomUUID();
  const existing:any=await db.prepare('SELECT owner FROM products WHERE id=?').bind(id).first();if(existing&&existing.owner!==owner)return json({error:'Product not found.'},404);
  await db.prepare('INSERT INTO products(id,owner,data,deleted,updated) VALUES(?,?,?,0,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated=excluded.updated WHERE owner=excluded.owner').bind(id,owner,JSON.stringify({...p,id}),new Date().toISOString()).run();return json({id});
 }
 if(action==='trash'||action==='restore'){
  await db.prepare('UPDATE products SET deleted=?,updated=? WHERE id=? AND owner=?').bind(action==='trash'?1:0,new Date().toISOString(),String(body.id),owner).run();return json({ok:true});
 }
 if(action==='settings'){
  const s=body.settings;if(!s||!Array.isArray(s.reminders)||s.reminders.some((x:any)=>![30,15,7,1].includes(x))||typeof s.displayName!=='string'||s.displayName.length>120||typeof s.phone!=='string'||s.phone.length>30)throw Error('Check your settings.');
  await db.prepare('INSERT INTO preferences(owner,data) VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET data=excluded.data').bind(owner,JSON.stringify(s)).run();return json({ok:true});
 }
 return json({error:'Unknown action.'},400);
 }catch(e){return json({error:e instanceof Error?e.message:'Could not save. Please try again.'},400);}
}
