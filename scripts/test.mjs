import {DatabaseSync} from 'node:sqlite'
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import worker from '../dist/server/index.js'
const sql=new DatabaseSync(':memory:')
sql.exec(fs.readFileSync('drizzle/0000_store.sql','utf8'))
sql.exec(fs.readFileSync('drizzle/0001_team.sql','utf8'))
sql.exec(fs.readFileSync('drizzle/0002_expenses.sql','utf8'))
sql.exec(fs.readFileSync('drizzle/0003_ai_group.sql','utf8'))
sql.exec(fs.readFileSync('drizzle/0004_pos.sql','utf8'))
sql.exec(fs.readFileSync('drizzle/0005_encargos_credit.sql','utf8'))
sql.exec(fs.readFileSync('drizzle/0006_independent_auth.sql','utf8'))
sql.exec(fs.readFileSync('drizzle/0007_online_store.sql','utf8'))
sql.exec(fs.readFileSync('drizzle/0008_admin_push.sql','utf8'))
sql.exec(fs.readFileSync('drizzle/0009_access_recovery.sql','utf8'))
sql.exec(fs.readFileSync('drizzle/0010_customer_chat_push.sql','utf8'))
sql.exec(fs.readFileSync('drizzle/0011_inventory_tools.sql','utf8'))
const env={STORE_OWNER:'test@example.invalid',SETUP_TOKEN:'x'.repeat(40),AUTH_PEPPER:'y'.repeat(64),ASSETS:{fetch(req){let p=new URL(req.url).pathname;const f='dist/assets'+p;return fs.existsSync(f)?new Response(fs.readFileSync(f),{headers:{'content-type':'image/webp'}}):new Response(null,{status:404})}},DB:{prepare(s){
const st=sql.prepare(s);let params=[]
return {bind(...x){params=x;return this},all(){return {results:st.all(...params)}},first(){return st.get(...params)},run(){return {meta:st.run(...params)}}}
},batch(list){sql.exec('BEGIN');try{list.forEach(x=>x.run());sql.exec('COMMIT')}catch(err){sql.exec('ROLLBACK');throw err}}}}
const shaTest=s=>createHash('sha256').update(s).digest('hex')
function testSession(user){
 const token=shaTest('test-session-'+user)
 sql.prepare('INSERT OR REPLACE INTO auth_sessions VALUES(?,?,?)').run(shaTest(token),user+'@example.invalid',Date.now()+3600000)
 return '__Host-encarguito='+token
}
async function call(path,body,priv=true,status=200){
 const headers={'content-type':'application/json',origin:'https://test.invalid'}
 if(priv)headers.cookie=testSession('test')
 const r=await worker.fetch(new Request('https://test.invalid'+path,{headers,method:body?'POST':'GET',body:JSON.stringify(body)}),env)
 assert.equal(r.status,status,path)
 return r.headers.get('content-type')?.includes('json')?r.json():r.text()
}
await call('/admin',undefined,false,302);await call('/admin');await call('/api/product',{},false,403);await call('/api/sale',{},false,403)
const catalog=async()=> (await call('/api/catalog')).items
const list=await catalog();assert.equal(list.length,803)
for(const x of list.filter(x=>x.img.startsWith('/foto/')))await call(x.img)
const p={...list[0],stock:3,promo:5}
await call('/api/product',p)
await call('/api/product',p,true,409)
const order={id:crypto.randomUUID(),method:'Zelle',lines:[{id:p.id,q:2,rev:1}]}
await call('/api/sale',order)
await call('/api/sale',order)
assert.equal((await catalog())[0].stock,1)
assert.equal((await call('/api/sales'))[0].total,10)
await call('/api/sale',{...order,id:crypto.randomUUID()},true,409)
assert.equal((await call('/api/sales')).length,1)
console.log('OK: access, catalog, local images, promos, POS, idempotency, stock')
assert.equal(new Set(list.map(x=>x.id)).size,803)
assert.equal(new Set(list.map(x=>x.c)).size,9)
assert.equal(list.flatMap(x=>x.extra).length,115)
for(const x of list.flatMap(x=>x.extra))await call(x)
const readAsVisitor=await call('/api/catalog',undefined,false)
assert.equal(readAsVisitor.admin,false)
assert.equal(readAsVisitor.items[0].rev,undefined)
const prev=env.STORE_OWNER
env.STORE_OWNER='other@example.invalid'
await call('/admin',undefined,true,403)
await call('/api/product',p,true,403)
await call('/api/sales',undefined,true,404)
env.STORE_OWNER=prev
await call('/api/product',{...p,id:null,stock:1,img:'https://example.com/test.webp',n:'Producto de prueba'})
assert.equal((await catalog()).length,804)
console.log('OK: 803 products, 9 categories, 115 extra photos, admin-only sales and editing')
const landing=await call('/',undefined,false)
assert.equal((landing.match(/<img fetchpriority="high"/g)||[]).length,8)
assert.ok(landing.includes('/foto/hero?v=4'))
assert.match(landing, /class="retail-dollars">\d+<\/span><span class="retail-cents">\.\d{2}<\/span>/)
assert.ok(landing.includes('rel="apple-touch-icon"'))
assert.ok(landing.includes('name="apple-mobile-web-app-title" content="Tu Encarguito"'))
const manifest=await worker.fetch(new Request('https://test.invalid/manifest.webmanifest'),env)
assert.equal(manifest.status,200)
const manifestData=await manifest.json()
assert.equal(manifestData.name,'Tu Encarguito');assert.equal(manifestData.display,'standalone')
for(const n of [180,192,512]){
 const icon=await worker.fetch(new Request('https://test.invalid/app-icon-'+n+'.png'),env)
 assert.equal(icon.status,200);const png=Buffer.from(await icon.arrayBuffer());assert.equal(png.readUInt32BE(16),n);assert.equal(png.readUInt32BE(20),n)
}
new Function(landing.split('<script>')[1].split('</script>')[0])
console.log('OK: first 8 products rendered in HTML before JS')
env.STORE_ADMIN='sister@example.invalid'
const visit=async(user,path,obj,status=200,secret='')=>{
 const headers={'content-type':'application/json',origin:'https://test.invalid','x-visitor':secret}
 if(user)headers.cookie=testSession(user)
 const res=await worker.fetch(new Request('https://test.invalid/api/'+path,{headers,method:obj?'POST':'GET',body:obj?JSON.stringify(obj):undefined}),env)
 assert.equal(res.status,status,path)
 return res.json()
}
assert.equal((await visit('sister','catalog')).role,'owner')
await visit('sister','team',{email:'employee@example.invalid',role:'manager'})
await visit('sister','team',{email:'cash@example.invalid',role:'cashier'})
await visit('employee','team',{email:'employee@example.invalid',role:'owner'},403)
for(const u of ['cash','employee',null]){
 for(const path of ['sales','team','report?month=2026-12'])await visit(u,path,null,404)
 await visit(u,'product',p,403)
}
const v=crypto.randomUUID()+crypto.randomUUID(),v2=crypto.randomUUID()+crypto.randomUUID()
await visit(null,'chat',{name:'Prueba',body:'Hola'},200,v)
assert.equal((await visit(null,'chat',null,200,v2)).length,0)
const threads=await visit('employee','inbox')
assert.equal(threads[0].pending,1)
await visit('cash','inbox',null,404)
await visit('employee','reply',{id:threads[0].id,body:'Buenas tardes'})
assert.equal((await visit(null,'chat',null,200,v))[1].body,'Buenas tardes')
assert.equal((await visit('sister','inbox'))[0].pending,0)
const product=(await catalog())[1]
await visit('sister','product',{...product,cost:2,stock:5})
const item=(await visit('employee','catalog')).items[1]
assert.equal(item.cost,undefined)
await visit('employee','stock',{id:item.id,rev:item.rev,stock:4})
await visit('cash','stock',{id:item.id,rev:2,stock:4},403)
await visit('cash','sale',{id:crypto.randomUUID(),method:'Zelle',lines:[{id:item.id,q:1,rev:2}]})
const report=await visit('sister','report?month='+new Date(Date.now()-14400000).toISOString().slice(0,7))
assert.equal(report[0].profit,item.p-2)
await visit('sister','team',{email:'employee@example.invalid',role:'remove'})
await visit('employee','inbox',null,404)
console.log('OK: co-owner, roles, access revocation, chat isolation, replies, stock, cost privacy, margins')
const month=new Date(Date.now()-14400000).toISOString().slice(0,7)
await visit('sister','expense',{day:month+'-01',label:'Transporte de prueba',amount:3})
const finance=await visit('sister','finance?month='+month)
assert.equal(finance.expenses[0].amount,3)
assert.equal(finance.days.reduce((a,b)=>a+b.profit,0),item.p-2)
await visit('cash','expense',{day:month+'-01',label:'No autorizado',amount:3},403)
await visit('cash','finance?month='+month,null,404)
await visit(null,'finance?month='+month,null,404)
console.log('OK: financial dashboard and expenses restricted to owners')

const reportAsk=(room,body,ask=true)=>({room,body,ask})
const ownAI=await visit('sister','ai',reportAsk('owners','Ganancias este mes'))
assert.equal(ownAI.length,2)
assert.match(ownAI[1].body,/Ganancia neta: Pendiente/)
assert.match(ownAI[1].body,/Gastos registrados: \$3.00/)
assert.equal((await visit('test','ai?room=owners')).length,2)
await visit('cash','ai?room=owners',null,403)
await visit('cash','ai',reportAsk('owners','Ganancias'),403)
await visit(null,'ai?room=team',null,403)
await visit(null,'ai',reportAsk('team','Inventario'),403)
const stockAI=await visit('cash','ai',reportAsk('team','Inventario'))
assert.match(stockAI.at(-1).body,/Productos en catálogo: 804/)
const denial=await visit('sister','ai',reportAsk('team','Reporte de ventas y ganancias'))
assert.match(denial.at(-1).body,/grupo privado/)
assert.doesNotMatch(denial.at(-1).body,/\$/)
const top=await visit('cash','ai',reportAsk('team','Productos más vendidos del mes'))
assert.match(top.at(-1).body,/unidades/)
assert.doesNotMatch(top.at(-1).body,/\$/)
await visit('sister','ai',reportAsk('team','Hola, equipo.',false))
assert.equal((await visit('cash','ai?room=team')).at(-1).body,'Hola, equipo.')
assert.equal((await visit('sister','ai?room=owners')).length,2)
await visit('employee','ai?room=team',null,403)
console.log('OK: AI report group, accurate expenses, private finance room, team chat, operational reports, role isolation')

const receiptItem=(await visit('sister','catalog')).items[1]
const saleRef=crypto.randomUUID()
const payload={id:saleRef,method:'Efectivo Bs',lines:[{id:receiptItem.id,q:1,rev:receiptItem.rev}],discount:10,customer:{name:'Cliente de prueba',document:'V-123',phone:'555-0100',address:'Valera'},payment:{currency:'VES',rate:100,received:10000,reference:'123'}}
await visit('cash','sale',payload,400)
await visit('sister','sale',payload)
const receipt=await visit('sister','receipt?id='+saleRef)
assert.equal(receipt.customer.name,'Cliente de prueba')
assert.equal(receipt.number,3)
assert.equal(receipt.discount,Math.round(receiptItem.p*100*0.1)/100)
assert.equal(receipt.payment.amount,Math.round(receipt.total*100*100)/100)
assert.equal(receipt.payment.change,10000-receipt.payment.amount)
assert.equal(receipt.margin,undefined)
await visit('cash','receipt?id='+saleRef,null,404)
await visit(null,'receipt?id='+saleRef,null,404)
assert.equal((await visit('cash','customers?q=V-123'))[0].name,'Cliente de prueba')
assert.ok(!(await visit('cash','receipts')).some(r=>r.id===saleRef))
assert.ok((await visit('sister','receipts')).some(r=>r.id===saleRef))
await visit('sister','sale',payload)
assert.equal((await visit('sister','receipt?id='+saleRef)).number,receipt.number)
assert.ok((await visit('sister','receipts')).length===3)
console.log('OK: receipt numbering and replay, customer lookup, discount and exchange-rate snapshot, tender/change, role-restricted history')
const day=new Date(Date.now()-14400000).toISOString().slice(0,10)
const searchByReceipt=await visit('sister','receipts?day='+day+'&q='+encodeURIComponent('TE-'+String(receipt.number).padStart(6,'0')))
assert.equal(searchByReceipt.length,1)
assert.equal(searchByReceipt[0].id,saleRef)
const cashSummary=await visit('cash','cash-summary?day='+day)
assert.equal(cashSummary.methods.reduce((a,b)=>a+b.qty,0),1)
const ownerSummary=await visit('sister','cash-summary?day='+day)
assert.equal(ownerSummary.methods.reduce((a,b)=>a+b.qty,0),3)
assert.ok(ownerSummary.methods.every(m=>m.margin===undefined))
await visit(null,'cash-summary?day='+day,null,404)
console.log('OK: date and document search, individual cashier close, no margin disclosure')
await visit('sister','team',{email:'employee@example.invalid',role:'manager'})
const orderInput={customer:'Cliente encargo',phone:'555-0111',items:'Zapatos Nike',platform:'Amazon',reference:'TRACK-1',status:'pending',expected:day,note:'Solicitud',total:80,cost:40}
const encargo=await visit('sister','encargos',orderInput)
const managerOrders=await visit('employee','encargos')
assert.equal(managerOrders[0].cost_cents,undefined)
assert.equal((await visit('sister','encargos'))[0].cost_cents,4000)
await visit('cash','encargos',null,404)
const deposit={id:encargo.id,kind:'encargo',amount:20,method:'Zelle',reference:'AB-1',key:crypto.randomUUID()}
await visit('employee','account-payment',deposit)
await visit('employee','account-payment',deposit)
assert.equal((await visit('sister','encargos'))[0].paid,2000)
await visit('employee','account-payment',{...deposit,key:crypto.randomUUID(),amount:70},400)
await visit('employee','encargos',{...orderInput,id:encargo.id,rev:1,total:10},400)
await visit('employee','encargos',{...orderInput,id:encargo.id,rev:1,status:'ordered',cost:null})
assert.equal((await visit('sister','encargos'))[0].cost_cents,4000)
await visit('cash','account-payment',{...deposit,key:crypto.randomUUID(),amount:1},403)
const creditItem=(await visit('cash','catalog')).items[2]
const credit={id:crypto.randomUUID(),method:'Crédito',lines:[{id:creditItem.id,q:1,rev:creditItem.rev}],customer:{name:'Cliente crédito',document:'V-FAKE'},credit:{due:day,initial:5,method:'Efectivo USD'}}
await visit('cash','sale',{...credit,customer:{name:'Solo nombre'}},400)
await visit('cash','sale',credit)
const creditReceipt=await visit('cash','receipt?id='+credit.id)
assert.equal(creditReceipt.credit_paid,500)
assert.equal(creditReceipt.credit_due,day)
const accounts=await visit('employee','accounts')
assert.equal(accounts.find(x=>x.id===credit.id).paid,500)
assert.equal(accounts.find(x=>x.id===encargo.id).paid,2000)
assert.ok(accounts.every(x=>x.cost_cents===undefined))
await visit('cash','accounts',null,404)
const currentSummary=await visit('sister','cash-summary?day='+day)
assert.equal(currentSummary.methods.find(m=>m.method==='Efectivo USD').amount,5)
assert.ok(!currentSummary.methods.some(m=>m.method==='Crédito'))
await visit('employee','account-payment',{kind:'sale',id:credit.id,amount:1,method:'Zelle',reference:'',key:crypto.randomUUID()})
assert.equal((await visit('cash','receipt?id='+credit.id)).credit_paid,600)
assert.equal((await visit('employee','account-payments?kind=sale&id='+credit.id)).length,2)
console.log('OK: order workflow, private costs, idempotent deposits, no overpayment, credit sale and balance, cash excludes uncollected credit')

const networkFetch=globalThis.fetch
try{
 const date=new Date(Date.now()-4*3600000).toISOString().slice(0,10)
 let consulted=0
 globalThis.fetch=async url=>{
  consulted++
  if(String(url).startsWith('https://ve.dolarapi.com/'))return Response.json({moneda:'USD',fuente:'oficial',promedio:80.1234,fechaActualizacion:date+'T00:00:00-04:00'})
  throw new Error('Unexpected BCV test request: '+url)
 }
 const quote=await visit('cash','bcv')
 assert.deepEqual(quote,{rate:80.1234,date,source:'DolarAPI'})
 assert.equal(consulted,1)
 assert.equal((await worker.fetch(new Request('https://test.invalid/api/bcv'),env)).status,403)
 const item=(await visit('cash','catalog')).items.find(x=>x.stock!==0)
 const anonymous={id:crypto.randomUUID(),method:'Pago móvil',lines:[{id:item.id,q:1,rev:item.rev}],payment:{currency:'VES',rate:quote.rate,rateSource:'bcv',rateDate:date}}
 await visit('cash','sale',{...anonymous,payment:{...anonymous.payment,rate:81}},409)
 await visit('cash','sale',anonymous)
 const receipt=await visit('cash','receipt?id='+anonymous.id)
 assert.equal(receipt.customer,null)
 assert.equal(receipt.payment.rateSource,'bcv')
 assert.equal(receipt.payment.rateDate,date)
 assert.equal(receipt.payment.rateProvider,'DolarAPI')
 assert.equal(receipt.payment.amount,Math.round(receipt.total*100*quote.rate)/100)
 assert.equal(consulted,1)
}finally{globalThis.fetch=networkFetch}
console.log('OK: BCV cache and rate snapshot, mismatch rejected, no customer or phone required for payment')

const noTrust=await worker.fetch(new Request('https://test.invalid/admin',{headers:{'oai-authenticated-user-id':'attacker','oai-authenticated-user-email':'test@example.invalid'}}),env)
assert.equal(noTrust.status,302)
assert.equal(new URL(noTrust.headers.get('location')).pathname,'/login')
async function authPost(path,fields,ip='127.0.0.1'){
 return worker.fetch(new Request('https://test.invalid'+path,{method:'POST',headers:{origin:'https://test.invalid','content-type':'application/x-www-form-urlencoded','CF-Connecting-IP':ip},body:new URLSearchParams(fields)}),env)
}
const pwd='T3st!abc'
assert.equal((await authPost('/setup',{email:'test@example.invalid',token:env.SETUP_TOKEN,password:'1234567'})).status,400)
assert.equal((await authPost('/setup',{email:'test@example.invalid',token:'wrong',password:pwd})).status,403)
assert.equal((await authPost('/setup',{email:'test@example.invalid',token:env.SETUP_TOKEN,password:pwd})).status,303)
assert.equal((await authPost('/setup',{email:'test@example.invalid',token:env.SETUP_TOKEN,password:pwd})).status,409)
assert.equal((await authPost('/login',{email:'test@example.invalid',password:'wrong-password-123'})).status,403)
const good=await authPost('/login',{email:'test@example.invalid',password:pwd})
assert.equal(good.status,303)
const cookie=good.headers.get('set-cookie').split(';')[0]
assert.match(good.headers.get('set-cookie'),/Secure; HttpOnly; SameSite=Lax/)
assert.equal((await worker.fetch(new Request('https://test.invalid/admin',{headers:{cookie}}),env)).status,200)
const invitation=await visit('test','invite',{email:'sister@example.invalid'})
const oneTime=new URL(invitation.url).searchParams.get('key')
const directActivation=await worker.fetch(new Request(invitation.url),env)
assert.equal(directActivation.status,200)
const directHTML=await directActivation.text()
assert.ok(directHTML.includes('type="hidden" value="'+oneTime+'"'))
assert.ok(!directHTML.includes('Código de activación<input'))
assert.equal(directActivation.headers.get('referrer-policy'),'no-referrer')
assert.equal(directActivation.headers.get('cache-control'),'no-store')
const badActivation=await authPost('/activate',{token:oneTime,password:'1234567'},'127.0.0.2')
assert.equal(badActivation.status,400)
const retryHTML=await badActivation.text()
assert.ok(retryHTML.includes(oneTime));assert.ok(retryHTML.includes('toggle-password'))
const formNonce=retryHTML.match(/name="csrf" value="([a-f0-9]{64})"/)[1]
const proofCookie=badActivation.headers.get('set-cookie').split(';')[0]
const safariPost=(origin,csrf,cookie)=>worker.fetch(new Request('https://test.invalid/activate',{method:'POST',headers:{origin,'cookie':cookie,'content-type':'application/x-www-form-urlencoded','CF-Connecting-IP':'127.0.0.2'},body:new URLSearchParams({token:oneTime,password:pwd,csrf})}),env)
assert.equal((await safariPost('https://foreign.invalid',formNonce,proofCookie)).status,403)
assert.equal((await worker.fetch(new Request('https://test.invalid/activate',{method:'POST',headers:{origin:'null',cookie:proofCookie},body:new URLSearchParams({token:'0'.repeat(64),password:pwd,csrf:'wrong'})}),env)).status,403)
assert.equal((await worker.fetch(new Request('https://test.invalid/activate',{method:'POST',headers:{origin:'null','sec-fetch-site':'cross-site'},body:new URLSearchParams({token:oneTime,password:pwd})}),env)).status,403)
const activated=await safariPost('null','wrong',proofCookie)
assert.equal(activated.status,303);assert.equal(activated.headers.get('location'),'/admin');assert.match(activated.headers.get('set-cookie'),/Secure; HttpOnly; SameSite=Lax/)
assert.equal((await authPost('/activate',{token:oneTime,password:pwd},'127.0.0.2')).status,403)
assert.equal((await authPost('/login',{email:'sister@example.invalid',password:pwd},'127.0.0.2')).status,303)
assert.equal((await worker.fetch(new Request('https://test.invalid/logout',{headers:{cookie}}),env)).status,303)
assert.equal((await worker.fetch(new Request('https://test.invalid/admin',{headers:{cookie}}),env)).status,302)
console.log('OK: independent account setup, hashed credentials, secure session, invitations, one-time activation, logout, forged identity headers rejected')

const publicRequest=(path,host='www.tuencargito.com',method='GET')=>worker.fetch(new Request('https://'+host+path,{method}),env)
const homeSEO=await publicRequest('/')
assert.equal(homeSEO.status,200)
assert.equal(homeSEO.headers.get('x-robots-tag'),null)
const homeText=await homeSEO.text()
assert.match(homeText,/rel="canonical" href="https:\/\/www.tuencargito.com\/"/)
assert.match(homeText,/property="og:image" content="https:\/\/www\.tuencargito\.com\/app-icon-512\.png\?v=2"/)
assert.match(homeText,/rel="apple-touch-icon" sizes="180x180" href="\/app-icon-180\.png\?v=2"/)
assert.match(homeText,/"@type":"Store"/)
assert.match(homeText,/"addressLocality":"Valera"/)
assert.match(homeText,/href="\/catalogo"/)
assert.match(homeText,/Encargos de Estados Unidos/)
const map=await publicRequest('/sitemap.xml')
assert.equal(map.status,200)
const mapText=await map.text()
assert.match(mapText,/<urlset/)
assert.match(mapText,/<loc>https:\/\/www.tuencargito.com\/catalogo<\/loc>/)
assert.ok((mapText.match(/<loc>/g)||[]).length>=800)
assert.doesNotMatch(mapText,/\/admin|\/api\//)
const sample=(await catalog()).find(p=>p.stock!==0&&p.brand)
const samplePath='/producto/'+encodeURIComponent(sample.id)
const productPage=await publicRequest(samplePath)
assert.equal(productPage.status,200)
const productText=await productPage.text()
assert.match(productText,/"@type":"Product"/)
assert.match(productText,/"priceCurrency":"USD"/)
assert.match(productText,/https:\/\/wa.me\/584125102502/)
assert.doesNotMatch(productText,/"cost":|"margin":|"rev":/)
assert.equal((await publicRequest('/producto/nonexistent')).status,404)
assert.equal((await publicRequest('/catalogo')).status,200)
assert.equal((await publicRequest('/robots.txt')).status,200)
assert.match(await (await publicRequest('/robots.txt')).text(),/Sitemap: https:\/\/www.tuencargito.com\/sitemap.xml/)
assert.equal((await publicRequest('/','preview.workers.dev')).headers.get('x-robots-tag'),'noindex, nofollow')
assert.equal((await publicRequest('/admin')).headers.get('x-robots-tag'),'noindex, nofollow')
assert.equal((await publicRequest('/api/catalog')).headers.get('x-robots-tag'),'noindex, nofollow')
assert.equal((await publicRequest('/','www.tuencargito.com','HEAD')).status,200)
console.log('OK: public SEO metadata, local business data, sitemap, product pages, index controls and private-route protection')

const www=await publicRequest('/catalogo?origen=google','www.tuencargito.com')
assert.equal(www.status,200)
assert.equal(www.headers.get('x-robots-tag'),null)
const apex=await publicRequest('/catalogo?origen=google','tuencargito.com')
assert.equal(apex.status,308)
assert.equal(apex.headers.get('location'),'https://www.tuencargito.com/catalogo?origen=google')
const http=await worker.fetch(new Request('http://tuencargito.com/admin'),env)
assert.equal(http.status,308)
assert.equal(http.headers.get('location'),'https://www.tuencargito.com/admin')
for(const file of ['wrangler.jsonc','wrangler.template.json']){
 const config=JSON.parse(fs.readFileSync(file,'utf8'))
 assert.deepEqual(config.routes,[{pattern:'tuencargito.com',custom_domain:true},{pattern:'www.tuencargito.com',custom_domain:true}])
}
console.log('OK: custom domains declared in deployment configuration; HTTPS and www fallback')
const views=JSON.parse(fs.readFileSync('worker/product-images.json'))
assert.equal(Object.keys(views).length,23)
assert.equal(Object.values(views).flatMap(x=>x.images).length,54)
for(const [id,v] of Object.entries(views)){
 const x=list.find(item=>item.id===id)
 assert.deepEqual([x.img,...x.extra],[...v.images,'/foto/'+id])
 assert.equal(new URL(v.page).protocol,'https:')
}
for(const clip of ['solo4','runfalcon']){
 const r=await worker.fetch(new Request('https://test.invalid/media/'+clip+'.mp4'),env)
 assert.equal(r.status,200)
 assert.equal(Buffer.from(await r.arrayBuffer()).subarray(4,8).toString(),'ftyp')
}
assert.ok(landing.includes('¡Feliz Año 2027!'))
const loginHTML=await call('/login',undefined,false)
assert.ok(loginHTML.includes('/recover')&&loginHTML.includes('/activate')&&loginHTML.includes('/setup'))
const recoverBody={email:'sister@example.invalid'}
assert.equal((await authPost('/recover',recoverBody)).status,503)
const sent=[]
env.RESEND_API_KEY='test';env.ACCESS_FROM='store@example.invalid'
globalThis.fetch=async (url,opts)=>{
 assert.equal(url,'https://api.resend.com/emails')
 sent.push(JSON.parse(opts.body))
 return Response.json({})
}
try{
 assert.equal((await authPost('/recover',{email:'unknown@example.invalid'})).status,200)
 assert.equal(sent.length,0)
 assert.equal((await authPost('/recover',recoverBody)).status,200)
 assert.equal(sent.length,1)
 assert.deepEqual(sent[0].to,[recoverBody.email])
 const activation=sent[0].text.match(/activate#([0-9a-f]{64})/)[1]
 assert.equal((await authPost('/activate',{token:activation,password:pwd},'127.0.0.9')).status,303)
 assert.equal((await authPost('/activate',{token:activation,password:pwd},'127.0.0.9')).status,403)
 assert.equal((await authPost('/login',{...recoverBody,password:pwd},'127.0.0.9')).status,303)
}finally{globalThis.fetch=networkFetch}
console.log('OK: 54 product views, 2 video clips, one-time recovery and email recipient restrictions (mock delivery)')

const originals=fs.readdirSync('worker/originals').filter(k=>k.endsWith('.webp'))
assert.equal(originals.length,862)
const defaultPaths=new Set(list.flatMap(p=>[p.img,...p.extra]))
for(const file of originals){
 const photo='/foto/'+file.slice(0,-5)
 assert.ok(defaultPaths.has(photo),photo)
 const response=await publicRequest(photo+'?calidad=original')
 assert.equal(response.status,200,photo)
 const data=Buffer.from(await response.arrayBuffer())
 assert.ok(data.equals(fs.readFileSync('dist/assets/foto-original/'+file)),photo)
 assert.equal(data.toString('ascii',8,12),'WEBP')
}
const indexPage=await (await publicRequest('/catalogo')).text()
assert.ok((indexPage.match(/<img loading="lazy"/g)||[]).length>=800)
const multi=list.find(p=>p.extra.length>=4)
const productHTML=await (await publicRequest('/producto/'+multi.id)).text()
for(const src of multi.extra)assert.ok(productHTML.includes(src+'?calidad=original'))
assert.ok(productHTML.includes('/?producto='+multi.id))
console.log('OK: 862 original photos, catalog thumbnails and links to full-resolution galleries')

const shop=async(path,{body,cookie,status=200}={})=>{
 const headers={'content-type':'application/json',origin:'https://test.invalid'}
 if(cookie)headers.cookie=cookie
 const response=await worker.fetch(new Request('https://test.invalid/api/shop/'+path,{headers,method:body?'POST':'GET',body:JSON.stringify(body)}),env)
 assert.equal(response.status,status,path)
 return response
}
const shopper=await shop('register',{body:{first_name:'Ana',last_name:'Pérez',email:'ana@example.invalid',password:'test-account-password'}})
const shopperCookie=shopper.headers.get('set-cookie').split(';')[0]
assert.equal((await (await shop('account',{cookie:shopperCookie})).json()).customer.first_name,'Ana')
const purchasable=(await catalog()).find(item=>item.stock!==0)
const onlineOrder={id:crypto.randomUUID(),lines:[{id:purchasable.id,q:1}],total:Math.round((purchasable.promo??purchasable.p)*100),method:'store'}
await shop('order',{body:{...onlineOrder,total:1},cookie:shopperCookie,status:409})
await shop('order',{body:onlineOrder,cookie:shopperCookie,status:201})
await shop('order',{body:onlineOrder,cookie:shopperCookie,status:409})
assert.equal((await (await shop('account',{cookie:shopperCookie})).json()).orders[0].status,'pending')
await shop('review',{cookie:shopperCookie,status:403})
await shop('review',{cookie:testSession('test'),body:{id:onlineOrder.id,status:'confirmed'},status:400})
const webPayment={id:onlineOrder.id,status:'confirmed',paymentMethod:'Pago móvil',rate:310.25,reference:'REF-WEB'}
await shop('review',{cookie:testSession('test'),body:{...webPayment,rate:0},status:400})
const markPaid=()=>shop('review',{cookie:testSession('test'),body:webPayment})
for(const confirmation of await Promise.all([markPaid(),markPaid()])){
 assert.equal((await confirmation.json()).saleId,onlineOrder.id)
}
const webReceipt=await visit('test','receipt?id='+onlineOrder.id)
assert.equal(webReceipt.total,onlineOrder.total/100)
assert.equal(webReceipt.payment.channel,'web')
assert.equal(webReceipt.payment.currency,'VES')
assert.equal(webReceipt.payment.reference,'REF-WEB')
assert.equal(sql.prepare('SELECT count(*) n FROM sales WHERE id=?').get(onlineOrder.id).n,1)
assert.ok((await visit('test','sales')).some(s=>s.id===onlineOrder.id))
assert.equal((await (await shop('account',{cookie:shopperCookie})).json()).orders[0].status,'confirmed')
const zelleOrder={...onlineOrder,id:crypto.randomUUID(),method:'zelle'}
await shop('order',{body:{...zelleOrder,proof:'data:image/svg+xml;base64,PHN2Zz4='},cookie:shopperCookie,status:400})
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+SsAAAAASUVORK5CYII='
await shop('order',{body:{...zelleOrder,proof:png},cookie:shopperCookie,status:201})
await shop('proof?id='+zelleOrder.id,{cookie:shopperCookie,status:403})
assert.equal((await shop('proof?id='+zelleOrder.id,{cookie:testSession('test')})).headers.get('content-type'),'image/png')
await shop('config',{body:{zelle:'Cuenta de prueba'},cookie:shopperCookie,status:403})
await shop('config',{body:{zelle:'Cuenta de prueba'},cookie:testSession('test')})
assert.equal((await (await shop('config')).json()).zelle,'Cuenta de prueba')
await visit('test','sale-correction',{id:onlineOrder.id,revision:0,action:'void',reason:'Cobro web de prueba'})
assert.equal((await (await shop('account',{cookie:shopperCookie})).json()).orders.find(o=>o.id===onlineOrder.id).status,'cancelled')
assert.ok(!(await visit('test','sales')).some(s=>s.id===onlineOrder.id))
assert.ok(landing.includes('Mi carrito')&&landing.includes('Compartir tienda')&&landing.includes('Recargar página'))
assert.ok(landing.includes('const carouselInterval=5000')&&landing.includes('moveCarousel(lane,1,true)'))
assert.ok(landing.includes('inventory-actions')&&landing.includes('dashSearchActions')&&landing.includes('id="stockState"'))
assert.match((await publicRequest('/')).headers.get('content-security-policy'), /script-src 'self' 'unsafe-inline';/)
assert.match((await publicRequest('/')).headers.get('content-security-policy'), /img-src 'self' https: data: blob:;/)
await shop('logout',{body:{},cookie:shopperCookie})
assert.equal((await (await shop('account',{cookie:shopperCookie})).json()).customer,null)
assert.equal(new Set(list.map(item=>item.id.replaceAll('-','').slice(0,12))).size,list.length)
console.log('OK: customer accounts, web checkout, private Zelle receipts, review and unique item labels')
const codes=await catalog()
assert.equal(codes.find(x=>x.id==='e097df52-be91-5c66-9bd3-5d836f569e01').barcode,'888254255809')
assert.equal(codes.find(x=>x.id==='7f935470-2865-577d-ab5b-ba031951078b').barcode,'197620757732')
const toLink=codes.find(x=>!x.barcode)
await call('/api/barcode',{id:toLink.id,barcode:'0197620757732'},true,409)
await call('/api/barcode',{id:toLink.id,barcode:'0123456789012'},false,403)
await call('/api/barcode',{id:toLink.id,barcode:'0123456789012'})
assert.equal((await catalog()).find(x=>x.id===toLink.id).barcode,'123456789012')
assert.equal((await call('/api/catalog',undefined,false)).items.find(x=>x.id===toLink.id).barcode,undefined)
assert.notDeepEqual(fs.readFileSync('dist/assets/foto/e097df52-be91-5c66-9bd3-5d836f569e01.webp'),Buffer.from(JSON.parse(fs.readFileSync('worker/photos/000.json'))['e097df52-be91-5c66-9bd3-5d836f569e01'].split(',')[1],'base64'))
console.log('OK: verified manufacturer barcodes, secure linking, product photo override')

assert.equal((await publicRequest('/admin-sw.js')).headers.get('service-worker-allowed'),'/')
assert.equal((await (await publicRequest('/manifest.webmanifest?admin=1')).json()).start_url,'/admin')
assert.equal((await worker.fetch(new Request('https://test.invalid/api/admin-push/key'),env)).status,403)
const pushAuth=testSession('test')
const pushHeaders={origin:'https://test.invalid',cookie:pushAuth,'content-type':'application/json'}
const keyResponse=await worker.fetch(new Request('https://test.invalid/api/admin-push/key',{headers:pushHeaders}),env)
assert.match((await keyResponse.json()).publicKey,/^[A-Za-z0-9_-]{87}$/)
const keyPair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits'])
const device={endpoint:'https://fcm.googleapis.com/fcm/send/test-device',keys:{p256dh:Buffer.from(await crypto.subtle.exportKey('raw',keyPair.publicKey)).toString('base64url'),auth:Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url')}}
const pushPost=(path,body,headers=pushHeaders,ctx)=>worker.fetch(new Request('https://test.invalid/api/'+path,{method:'POST',headers,body:JSON.stringify(body)}),env,ctx)
assert.equal((await pushPost('admin-push/subscribe',{...device,endpoint:'https://fcm.googleapis.com.invalid/'})).status,400)
assert.equal((await pushPost('admin-push/subscribe',device)).status,200)
const pushFetch=globalThis.fetch
let deliveries=0
globalThis.fetch=async(url,options)=>{
 assert.equal(url,device.endpoint)
 assert.equal(options.headers['content-encoding'],'aes128gcm')
 assert.match(options.headers.authorization,/^vapid /)
 deliveries++
 return new Response(null,{status:201})
}
try{
 assert.equal((await pushPost('admin-push/test',{endpoint:device.endpoint,activation:true})).status,200)
 const tasks=[]
 const ctx={waitUntil(task){tasks.push(task)}}
 const visitorHeaders={...pushHeaders,cookie:'','x-visitor':crypto.randomUUID()+crypto.randomUUID()}
 assert.equal((await pushPost('chat',{name:'Prueba privada',body:'Hola'},visitorHeaders,ctx)).status,200)
 assert.equal((await pushPost('chat',{body:'Seguimiento'},visitorHeaders,ctx)).status,200)
 assert.equal((await pushPost('shop/order',{...onlineOrder,id:crypto.randomUUID(),email:'prueba@example.invalid',name:'Prueba'},visitorHeaders,ctx)).status,201)
 await Promise.all(tasks)
 assert.equal(deliveries,4)
 assert.equal((await pushPost('admin-push/unsubscribe',{endpoint:device.endpoint})).status,200)
}finally{globalThis.fetch=pushFetch}
console.log('OK: admin service worker, permission checks and Web Push transport on chat and checkout')

const business={tradeName:'Tu Encarguito Prueba',legalName:'Encarguito Prueba C.A.',rif:'j123456789',address:'Valera, Trujillo',phone:'+58 412 555 5555',email:'ventas@example.invalid',zelle:'pagos@example.invalid'}
await shop('store-profile',{cookie:shopperCookie,status:403})
await shop('store-profile',{body:business,cookie:shopperCookie,status:403})
await shop('store-profile',{body:{...business,rif:'mal'},cookie:testSession('test'),status:400})
const savedProfile=await (await shop('store-profile',{body:business,cookie:testSession('test')})).json()
assert.equal(savedProfile.profile.rif,'J-12345678-9')
assert.equal((await (await shop('config')).json()).zelle,business.zelle)
const forReceipt=(await catalog()).find(item=>item.stock===null||item.stock>0)
const settingsSale={id:crypto.randomUUID(),method:'Efectivo USD',lines:[{id:forReceipt.id,q:1,rev:forReceipt.rev}]}
await call('/api/sale',settingsSale)
await shop('store-profile',{body:{...business,tradeName:'Nombre cambiado'},cookie:testSession('test')})
const storeReceipt=await call('/api/receipt?id='+settingsSale.id)
assert.equal(storeReceipt.payment.store.tradeName,business.tradeName)
assert.equal(storeReceipt.payment.store.rif,'J-12345678-9')
assert.equal((await call('/api/receipt?id='+order.id)).payment.store.rif,'')
console.log('OK: owner-only store settings, receipt snapshots and shared Zelle settings')

const ownLogin=await authPost('/login',{email:'test@example.invalid',password:pwd,remember:'yes'},'127.0.0.18')
assert.equal(ownLogin.status,303)
assert.match(ownLogin.headers.get('set-cookie'),/Max-Age=604800; Secure; HttpOnly/)
const activeCookie=ownLogin.headers.get('set-cookie').split(';')[0]
const codeRequest=(password,cookie=activeCookie)=>worker.fetch(new Request('https://test.invalid/api/admin-backup-codes',{
 method:'POST',headers:{origin:'https://test.invalid','content-type':'application/json',cookie},body:JSON.stringify({password})
}),env)
assert.equal((await codeRequest(pwd,'')).status,403)
assert.equal((await codeRequest('wrong-password')).status,403)
const codesResponse=await codeRequest(pwd)
assert.equal(codesResponse.status,200)
assert.equal(codesResponse.headers.get('cache-control'),'private, no-store')
const {codes:backupCodes}=await codesResponse.json()
assert.equal(new Set(backupCodes).size,6)
assert.ok(backupCodes.every(code=>/^([A-F0-9]{6}-){3}[A-F0-9]{6}$/.test(code)))
const confirmCode=(email,token)=>authPost('/backup-access',{email,token,password:'New-key-123!'},'127.0.0.29')
assert.equal((await confirmCode('sister@example.invalid',backupCodes[0])).status,403)
assert.equal((await confirmCode('test@example.invalid',backupCodes[0])).status,303)
assert.equal((await confirmCode('test@example.invalid',backupCodes[0])).status,403)
assert.equal((await worker.fetch(new Request('https://test.invalid/admin',{headers:{cookie:activeCookie}}),env)).status,302)
assert.equal((await authPost('/login',{email:'test@example.invalid',password:'New-key-123!'},'127.0.0.29')).status,303)
assert.equal((await confirmCode('test@example.invalid',backupCodes[1])).status,303)
assert.equal((await worker.fetch(new Request('https://test.invalid/scanner.js'),env)).status,200)
console.log('OK: private multi-code recovery, separate accounts, single-use codes, old sessions revoked, 7-day opt-in and local inventory scanner')

const adminLoginHtml=await (await worker.fetch(new Request('https://test.invalid/login'),env)).text()
assert.match(adminLoginHtml,/rel="manifest" href="\/manifest\.webmanifest\?admin=1"/)
assert.match(adminLoginHtml,/rel="apple-touch-icon" sizes="180x180"/)
const adminInstall=await (await worker.fetch(new Request('https://test.invalid/manifest.webmanifest?admin=1'),env)).json()
assert.equal(adminInstall.short_name,'Encarguito Admin')
assert.equal(adminInstall.start_url,'/admin')
console.log('OK: the iPhone can install the administrator directly from the signed-out login page')

assert.match(landing,/Probar en esta página/)
assert.match(landing,/Tienes un nuevo mensaje en el chat de Tu Encarguito/)
assert.match(landing,/activation:true/)
console.log('OK: visible chat alerts, preview and opt-in confirmation')

const customerVisitorA=crypto.randomUUID()+crypto.randomUUID()
const customerVisitorB=crypto.randomUUID()+crypto.randomUUID()
const customerHeaders=visitor=>({...pushHeaders,cookie:'','x-visitor':visitor})
const customerSupportHeaders={...pushHeaders,cookie:testSession('test')}
const customerDeviceA={...device,endpoint:'https://web.push.apple.com/QATuEncarguitoA'}
const customerDeviceB={...device,endpoint:'https://fcm.googleapis.com/fcm/send/customer-b'}
const viaCustomer=(path,body,visitor,ctx)=>pushPost('customer-push/'+path,body,customerHeaders(visitor),ctx)
assert.equal((await worker.fetch(new Request('https://test.invalid/api/customer-push/key'),env)).status,403)
assert.equal((await pushPost('customer-push/subscribe',customerDeviceA,{...customerHeaders(customerVisitorA),origin:'https://other.invalid'})).status,403)
const customerNetwork=globalThis.fetch
const customerDeliveries=[]
globalThis.fetch=async(url,options)=>{
 assert.ok([customerDeviceA.endpoint,customerDeviceB.endpoint].includes(url))
 assert.equal(options.headers['content-encoding'],'aes128gcm')
 customerDeliveries.push(url)
 return new Response(null,{status:201})
}
try{
 assert.equal((await viaCustomer('subscribe',customerDeviceA,customerVisitorA)).status,200)
 assert.equal((await viaCustomer('subscribe',customerDeviceB,customerVisitorB)).status,200)
 assert.equal((await viaCustomer('test',{endpoint:customerDeviceB.endpoint},customerVisitorA)).status,502)
 assert.equal((await viaCustomer('test',{endpoint:customerDeviceA.endpoint},customerVisitorA)).status,200)
 assert.deepEqual(customerDeliveries,[customerDeviceA.endpoint])

 const pending=[]
 const background={waitUntil(task){pending.push(task)}}
 assert.equal((await pushPost('chat',{name:'Prueba cliente A',body:'Prueba de mi chat'},customerHeaders(customerVisitorA),background)).status,200)
 const thread=sql.prepare('SELECT id FROM threads WHERE secret=?').get(customerVisitorA)
 assert.ok(thread?.id)
 assert.equal((await pushPost('reply',{id:thread.id,body:'Respuesta de prueba'},customerSupportHeaders,background)).status,200)
 await Promise.all(pending.splice(0))
 assert.deepEqual(customerDeliveries,[customerDeviceA.endpoint,customerDeviceA.endpoint])
 assert.equal((await viaCustomer('unsubscribe',{endpoint:customerDeviceA.endpoint},customerVisitorB)).status,200)
 assert.equal((await viaCustomer('test',{endpoint:customerDeviceA.endpoint},customerVisitorA)).status,200)
 assert.equal((await viaCustomer('unsubscribe',{endpoint:customerDeviceA.endpoint},customerVisitorA)).status,200)
 assert.equal((await pushPost('reply',{id:thread.id,body:'Respuesta tras desactivar'},customerSupportHeaders,background)).status,200)
 await Promise.all(pending)
 assert.deepEqual(customerDeliveries,[customerDeviceA.endpoint,customerDeviceA.endpoint,customerDeviceA.endpoint])
}finally{globalThis.fetch=customerNetwork}
const sharedWorker=await (await publicRequest('/admin-sw.js')).text()
assert.match(sharedWorker,/\/\?chat=1/)
assert.match(landing,/¿Quieres activar las notificaciones de Tu Encarguito\?/)
console.log('OK: customer chat push opt-in, per-conversation isolation, opt-out, iPhone endpoint and conversation deep link')

const smallProductPhoto='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/wAALCAAIAAgBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q=='
const stockDraft={n:'Control interno · foto y caja',p:24,c:'Ropa',stock:4,cost:8,promo:null,photo:smallProductPhoto,barcode:'TE-QA-Photo'}
await visit('cash','product',stockDraft,403)
await visit('test','product',{...stockDraft,photo:'data:image/jpeg;base64,MTIz'},400)
const addedStock=await visit('test','product',stockDraft)
const newPhotoItem=(await visit('test','catalog')).items.find(p=>p.id===addedStock.id)
assert.match(newPhotoItem.img,/^\/foto-producto\/[a-f0-9-]{36}$/)
const fullPhoto=await publicRequest(newPhotoItem.img)
assert.equal(fullPhoto.status,200)
assert.equal(fullPhoto.headers.get('content-type'),'image/jpeg')
assert.deepEqual(Buffer.from(await fullPhoto.arrayBuffer()),Buffer.from(smallProductPhoto.split(',')[1],'base64'))
assert.equal((await publicRequest(newPhotoItem.img,'www.tuencargito.com','HEAD')).status,200)
assert.match(newPhotoItem.barcode,/^TE-QA-PHOTO$/)
assert.equal((await visit('cash','catalog')).items.find(p=>p.id===newPhotoItem.id).cost,undefined)
const saleInput={id:crypto.randomUUID(),method:'Efectivo USD',lines:[{id:newPhotoItem.id,q:2,rev:newPhotoItem.rev}],payment:{currency:'USD',reference:'Primera'}}
await visit('cash','sale',saleInput)
assert.equal((await visit('test','catalog')).items.find(p=>p.id===newPhotoItem.id).stock,2)
const correction={id:saleInput.id,revision:0,action:'edit',reason:'Corrección de referencia',name:'Prueba cliente',document:'V-12345',reference:'Actualizada'}
await visit('cash','sale-correction',correction,403)
await visit('test','sale-correction',correction)
await visit('test','sale-correction',correction,409)
const corrected=await visit('test','receipt?id='+saleInput.id)
assert.equal(corrected.payment.reference,'Actualizada')
assert.equal(corrected.customer.name,'Prueba cliente')
assert.equal(corrected.changes.length,1)
await visit('test','sale-correction',{id:credit.id,revision:0,action:'void',reason:'Con abonos'},409)
const voidSale={id:saleInput.id,revision:1,action:'void',reason:'Se devolvió el cobro de prueba'}
await visit('test','sale-correction',voidSale)
await visit('test','sale-correction',voidSale,409)
assert.equal((await visit('test','catalog')).items.find(p=>p.id===newPhotoItem.id).stock,4)
assert.equal((await visit('test','receipt?id='+saleInput.id)).voided,true)
assert.equal(sql.prepare('SELECT count(*) AS n FROM active_sales WHERE id=?').get(saleInput.id).n,0)
assert.ok((await visit('test','receipts?day='+day)).some(r=>r.id===saleInput.id&&r.voided===1))
assert.match(landing,/Tomar foto/)
assert.match(landing,/Elegir de la galería/)
assert.match(landing,/hidden=!\(k==='team'\|\|k==='store-settings'\)/)
console.log('OK: camera/gallery input, local SKU photos, private costs, audited receipt corrections, void inventory restoration and settings-only push controls')
