import { Miniflare } from 'miniflare';
import { readFile, readdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
const paths=await readdir('dist/server',{recursive:true});const modules=['index.js',...paths.filter(p=>p.endsWith('.js')&&p!=='index.js')].map(p=>({type:'ESModule',path:resolve('dist/server',p)}));
const mf=new Miniflare({modules,modulesRoot:resolve('dist/server'),compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],d1Databases:['DB'],r2Buckets:['BUCKET'],assets:{directory:resolve('dist/client'),binding:'ASSETS',routerConfig:{has_user_worker:true,invoke_user_worker_ahead_of_assets:true}}});
const checks=[];
const check=(name,pass)=>{assert.ok(pass,name);checks.push(name)};
const call=async(body=null,owner='test-owner-a',query='',extra={})=>{
 const headers={...extra};if(owner){headers['oai-authenticated-user-id']=owner;headers['oai-authenticated-user-email']=owner+'@example.test'}
 let data=body;if(body instanceof FormData){const encoded=new Request('https://wallet.test',{method:'POST',body});headers['Content-Type']=encoded.headers.get('Content-Type');data=await encoded.arrayBuffer();}if(body&&!(body instanceof FormData)){data=JSON.stringify(body);headers['Content-Type']='application/json'}
 return mf.dispatchFetch('https://wallet.test/api/wallet'+query,{method:body?'POST':'GET',headers,body:data});
};
try{
 const db=await mf.getD1Database('DB');for(const filename of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort()){const sql=await readFile('drizzle/'+filename,'utf8');for(const statement of sql.split(';').map(x=>x.replace(/--> statement-breakpoint/g,'').trim()).filter(Boolean))await db.prepare(statement).run();}
 const anon=await call(null,null);assert.equal(anon.status,401,await anon.text());checks.push('Anonymous requests rejected');
 const id=crypto.randomUUID();const p={id,name:'QA Laptop',brand:'Test',purchase:'2026-12-03',price:'45000',category:'Computers',coverages:[{id:'coverage',name:'Main warranty',type:'Warranty',start:'2026-12-03',end:'2027-12-03'}],claims:[]};
 let r=await call({action:'save',product:p});assert.equal(r.status,200,await r.text());checks.push('Product saved to D1');
 check('Product persists across requests',(await(await call()).json()).products.some(x=>x.id===id));
 check('Other accounts cannot read product',!(await(await call(null,'test-owner-b')).json()).products.some(x=>x.id===id));
 check('Other accounts cannot overwrite product',(await call({action:'save',product:p},'test-owner-b')).status===404);
 for(const end of ['2026-02-30','2025-01-01'])check('Invalid or backwards date rejected: '+end,(await call({action:'save',product:{...p,coverages:[{...p.coverages[0],end}]}})).status===400);
 check('Cross-origin write rejected',(await call({action:'save',product:p},'test-owner-a','',{Origin:'https://other.test'})).status===403);
 const pdf='%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n';
 const uploadForm=(content,name)=>{const f=new FormData();f.append('product',id);f.append('kind','Invoice');f.append('file',new File([content],name,{type:'application/pdf'}));return f;};
 r=await call(uploadForm(pdf,'test-invoice.pdf'),'test-owner-a','?action=upload');const doc=await r.json();assert.equal(r.status,200,JSON.stringify(doc));checks.push('PDF stored in R2');
 r=await call(null,'test-owner-a','?document='+doc.id+'&download=1');check('Document downloaded byte-for-byte',r.status===200&&await r.text()===pdf);
 check('Cross-account document access rejected',(await call(null,'test-owner-b','?document='+doc.id)).status===404);
 check('Fake PDF rejected by content signature',(await call(uploadForm('<script>not a PDF</script>','fake.pdf'),'test-owner-a','?action=upload')).status===400);
 await call({action:'trash',id});check('Recoverable trash persists',(await(await call()).json()).products.some(x=>x.id===id&&x.deleted));
 await call({action:'restore',id});const restored=await(await call()).json();check('Restore retains record and documents',restored.products.some(x=>x.id===id&&!x.deleted)&&restored.documents.some(x=>x.product===id));
 p.claims=[{id:'claim',date:'2026-12-03',issue:'Screen flickering',status:'In progress',notes:'Service booked',reference:'QA001'}];await call({action:'save',product:p});check('Claim update persists',(await(await call()).json()).products.find(x=>x.id===id).claims[0].status==='In progress');
 await call({action:'settings',settings:{displayName:'Test',phone:'',reminders:[30,15,7]}});check('Reminder settings persist',JSON.stringify((await(await call()).json()).settings.reminders)==='[30,15,7]');
 console.log(JSON.stringify({passed:checks.length,checks},null,2));
}finally{await mf.dispose()}
