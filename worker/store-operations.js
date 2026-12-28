const operationsId=x=>typeof x==='string'&&/^[a-f0-9-]{36}$/.test(x)
const operationsText=(x,n)=>typeof x==='string'&&x.trim().length<=n
const promoCode=x=>String(x??'').trim().toUpperCase()
const teamRoles=['owner','manager','cashier']
async function walletBalance(db,email){
 return email?(await db.prepare('SELECT coalesce(sum(cents),0) AS total FROM wallet_entries WHERE email=?').bind(email).first()).total:0
}
async function deliveryFee(db){
 const data=await db.prepare("SELECT value FROM shop_settings WHERE key='delivery_cents'").first()
 return data?Number(data.value):null
}
async function quoteShop(db,a,customer){
 if(!Array.isArray(a.lines)||!a.lines.length||a.lines.length>18)return {error:'Revisa la bolsa.'}
 const items=await inventory(db),seen=new Set(),lines=[]
 for(const line of a.lines){
  const item=items.get(line?.id),qty=line?.q
  if(!item||seen.has(item.id)||!Number.isInteger(qty)||qty<1||qty>99||item.stock!==null&&qty>item.stock)return {error:'Revisa las existencias y cantidades.'}
  seen.add(item.id);lines.push({id:item.id,name:item.n,q:qty,cents:Math.round((item.promo??item.p)*100)})
 }
 const delivery=a.delivery==='delivery'?'delivery':'pickup',sub=lines.reduce((n,x)=>n+x.cents*x.q,0)
 let shipping=0,discount=0
 if(delivery==='delivery'){
  shipping=await deliveryFee(db)
  if(shipping===null)return {error:'El envío todavía no está disponible en línea.'}
 }
 const code=promoCode(a.promo)
 if(code){
  const offer=await db.prepare('SELECT * FROM shop_promotions WHERE code=? AND active=1').bind(code).first()
  if(!offer)return {error:'Ese código de promoción no está activo.'}
  if(offer.first_only){
   if(!customer)return {error:'Inicia sesión para usar la promoción de primer pedido.'}
   const previous=await db.prepare("SELECT id FROM shop_orders WHERE customer_account=? AND status<>'rejected' AND (?=0 OR delivery='delivery') LIMIT 1").bind(customer.email,offer.kind==='shipping'?1:0).first()
   if(previous)return {error:offer.kind==='shipping'?'Este cupón es para el primer envío.':'Este cupón es para el primer pedido.'}
  }
  if(offer.kind==='shipping'){
   if(delivery!=='delivery')return {error:'Elige envío para usar este cupón.'}
   discount=shipping
  }else discount=offer.kind==='fixed'?Math.min(offer.amount,sub):Math.min(sub,Math.round(sub*offer.amount/100))
 }
 const total=sub+shipping-discount,balance=await walletBalance(db,customer?.email)
 const wallet=a.wallet===true?Math.min(total,balance):0
 return {delivery,lines,sub,shipping,discount,code,total,balance,wallet,due:total-wallet}
}

async function storeOperations(request,env,url,staff,ctx){
 const path=url.pathname.slice('/api/operations/'.length),db=env.DB,{role,email,owner}=staff
 if(request.method==='GET'){
  if(path==='offers-key')return json({publicKey:(await pushKeys(env,true)).public_key})
  if(path==='tasks'&&teamRoles.includes(role)){
   const tasks=(await db.prepare('SELECT * FROM staff_tasks WHERE (?=1 OR assignee=?) ORDER BY complete,id DESC LIMIT 250').bind(owner?1:0,email).all()).results
   const team=owner?[...new Set([...ownEmails(env),...(await db.prepare('SELECT email FROM staff').all()).results.map(x=>x.email)])]:[]
   return json({tasks,team,viewer:email})
  }
  if(path==='offers'&&owner)return json(await db.prepare('SELECT count(*) AS count FROM customer_offer_devices').first())
  if(path==='promotions'&&owner)return json({promotions:(await db.prepare('SELECT * FROM shop_promotions ORDER BY code').all()).results,delivery:await deliveryFee(db)})
  if(path==='wallet'&&owner){
   const q=(url.searchParams.get('q')||'').trim().slice(0,120)
   const customers=(await db.prepare("SELECT c.email,c.first_name,c.last_name,coalesce((SELECT sum(w.cents) FROM wallet_entries w WHERE w.email=c.email),0) AS balance FROM shop_customers c WHERE instr(lower(c.email||' '||c.first_name||' '||c.last_name),lower(?))>0 OR ?='' ORDER BY c.email LIMIT 80").bind(q,q).all()).results
   return json(customers)
  }
  return fail('Acceso restringido.',403)
 }
 if(request.method!=='POST'||request.headers.get('origin')!==url.origin||request.headers.get('content-type')!=='application/json')return fail('Acceso restringido.',403)
 const a=await request.json().catch(()=>null)
 if(!a||typeof a!=='object')return fail()
 if(path==='offer-subscribe'||path==='offer-unsubscribe'){
  if(!validPushEndpoint(a.endpoint)||!/^[a-f0-9]{64}$/.test(a.optOut??''))return fail('Suscripción inválida.')
  const proof=await sha(a.optOut)
  if(path==='offer-unsubscribe'){await db.prepare('DELETE FROM customer_offer_devices WHERE endpoint=? AND opt_out=?').bind(a.endpoint,proof).run();return json({ok:true})}
  if(!validSubscription(a)||!await rateLimit(request,env,'offer-subscribe'))return fail('Revisa el permiso de notificaciones.')
  const sub={endpoint:a.endpoint,expirationTime:null,keys:{p256dh:a.keys.p256dh,auth:a.keys.auth}}
  const saved=await db.prepare('INSERT INTO customer_offer_devices VALUES(?,?,?) ON CONFLICT(endpoint) DO UPDATE SET subscription=excluded.subscription WHERE opt_out=excluded.opt_out').bind(a.endpoint,JSON.stringify(sub),proof).run()
  return saved.meta.changes?json({ok:true}):fail('Este dispositivo ya tiene otra suscripción.',409)
 }
 if(path==='task-done'&&teamRoles.includes(role)){
  const r=await db.prepare('UPDATE staff_tasks SET complete=1 WHERE id=? AND assignee=? AND complete=0').bind(String(a.id||''),email).run()
  return r.meta.changes?json({ok:true}):fail('La tarea no está disponible.',409)
 }
 if(!owner)return fail('Acceso restringido.',403)
 if(path==='tasks'){
  const person=normalizedEmail(a.assignee)
  if(!operationsId(a.id)||!await permitted(person,env)||!operationsText(a.title,160)||!a.title.trim()||!operationsText(a.due,10)||a.due&&!validDay(a.due))return fail('Revisa la persona, la tarea y la fecha.')
  const r=await db.prepare('INSERT OR IGNORE INTO staff_tasks(id,assignee,title,due) VALUES(?,?,?,?)').bind(a.id,person,a.title.trim(),a.due).run()
  if(r.meta.changes)queueAdminPush(ctx,env,'task',person)
  return json({ok:true})
 }
 if(path==='offers'){
  if(!operationsId(a.campaign)||!operationsText(a.title,60)||!a.title.trim()||!operationsText(a.body,150)||!a.body.trim()||typeof a.after!=='string'||a.after&&!validPushEndpoint(a.after))return fail('Revisa la oferta.')
  if(!a.after&&!await rateLimit(request,env,'start-offer',email))return fail('Espera antes de iniciar otra campaña.',429)
  const {results}=await db.prepare('SELECT endpoint,subscription FROM customer_offer_devices WHERE endpoint>? ORDER BY endpoint LIMIT 21').bind(a.after).all()
  const page=results.slice(0,20),devices=[]
  for(const item of page){
   const r=await db.prepare('INSERT OR IGNORE INTO customer_push_sent VALUES(?,?)').bind(a.campaign,item.endpoint).run()
   if(r.meta.changes)devices.push(item)
  }
  const sent=await sendWebPush(env,devices,{title:a.title.trim(),body:a.body.trim(),target:'/'},d=>db.prepare('DELETE FROM customer_offer_devices WHERE endpoint=?').bind(d.endpoint).run(),86400)
  return json({sent,attempted:devices.length,next:results.length>20?page.at(-1).endpoint:null})
 }
 if(path==='delivery'){
  if(a.cents!==null&&(!Number.isInteger(a.cents)||a.cents<0||a.cents>100000))return fail('Indica una tarifa en USD válida.')
  if(a.cents===null)await db.prepare("DELETE FROM shop_settings WHERE key='delivery_cents'").run()
  else await db.prepare("INSERT INTO shop_settings VALUES('delivery_cents',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(String(a.cents)).run()
  return json({ok:true})
 }
 if(path==='promotions'){
  const code=promoCode(a.code)
  if(!/^[A-Z0-9-]{3,24}$/.test(code)||!['shipping','percent','fixed'].includes(a.kind)||!Number.isInteger(a.amount)||a.amount<0||(a.kind==='percent'&&(a.amount<1||a.amount>100))||(a.kind==='fixed'&&(a.amount<1||a.amount>1e7)))return fail('Revisa el código y el descuento.')
  await db.prepare('INSERT INTO shop_promotions VALUES(?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET kind=excluded.kind,amount=excluded.amount,first_only=excluded.first_only,active=excluded.active').bind(code,a.kind,a.kind==='shipping'?0:a.amount,a.first===true?1:0,a.active===false?0:1).run()
  return json({code})
 }
 if(path==='wallet'){
  const person=normalizedEmail(a.email)
  if(!operationsId(a.id)||!Number.isInteger(a.cents)||a.cents<1||a.cents>1e7||!operationsText(a.note,140)||!a.note.trim())return fail('Revisa el monto y el motivo del abono.')
  if(!await db.prepare('SELECT email FROM shop_customers WHERE email=?').bind(person).first())return fail('Selecciona un cliente registrado.',404)
  await db.prepare('INSERT OR IGNORE INTO wallet_entries VALUES(?,?,?,?,?)').bind('credit:'+a.id,person,a.cents,a.note.trim(),new Date().toISOString()).run()
  return json({balance:await walletBalance(db,person)})
 }
 if(path==='staff-password'){
  const person=normalizedEmail(a.email)
  if(!shopEmail(person)||ownEmails(env).includes(person)||!['manager','cashier'].includes(a.role)||!passwordOK(a.password)||a.password.length<12)return fail('Revisa el correo, el rol y la clave temporal de al menos 12 caracteres.')
  if(await db.prepare('SELECT email FROM auth_accounts WHERE email=?').bind(person).first())return fail('Esta cuenta ya tiene acceso.',409)
  const hashed=await passHash(a.password,env.AUTH_PEPPER)
  try{await db.batch([
   db.prepare('INSERT INTO auth_accounts(email,password_hash,must_change) VALUES(?,?,1)').bind(person,hashed),
   db.prepare('INSERT INTO staff VALUES(?,?) ON CONFLICT(email) DO UPDATE SET role=excluded.role').bind(person,a.role),
   db.prepare('DELETE FROM auth_invites WHERE email=?').bind(person)
  ])}catch{return fail('No se pudo crear el acceso o ya existe.',409)}
  return json({ok:true})
 }
 if(path==='sale-correction'){
  if(!operationsId(a.id)||!Number.isInteger(a.rev)||!operationsText(a.name,120)||!operationsText(a.document,120)||!operationsText(a.phone,120)||!operationsText(a.reference,100)||!a.name.trim()&&[a.document,a.phone].some(v=>v.trim()))return fail('Revisa los datos.')
  const original=await db.prepare('SELECT method,total,customer_json,payment_json FROM sales WHERE id=?').bind(a.id).first()
  if(!original)return fail('Venta no encontrada.',404)
  const payment=original.payment_json?JSON.parse(original.payment_json):{},prior=original.customer_json?JSON.parse(original.customer_json):{}
  const method=a.method||original.method,currency=payment.currency||'USD'
  if(method!==original.method){
   if(original.method==='Crédito'||!paymentMethods.includes(method)||['Efectivo Bs','Pago móvil'].includes(method)&&currency!=='VES'||['Efectivo USD','Zelle'].includes(method)&&currency!=='USD')return fail('El método debe ser compatible con la moneda de la venta.')
   if(method.startsWith('Efectivo')){
    const total=payment.amount??original.total
    if(!Number.isFinite(a.received)||a.received<total||a.received>1e12||Math.round(a.received*100)/100!==a.received)return fail('Indica el efectivo realmente recibido.')
    payment.received=a.received;payment.change=Math.round((a.received-total)*100)/100
   }else{payment.received=null;payment.change=null}
  }
  payment.reference=a.reference.trim()
  const customer=a.name.trim()?{name:a.name.trim(),document:a.document.trim(),phone:a.phone.trim(),address:prior.address||''}:null
  if(customer&&prior.id&&customer.name===prior.name&&customer.document===prior.document&&customer.phone===prior.phone)customer.id=prior.id
  const saved=await db.prepare('UPDATE sales SET method=?,customer_json=?,payment_json=?,correction_rev=correction_rev+1,correction_editor=? WHERE id=? AND correction_rev=?').bind(method,customer?JSON.stringify(customer):null,JSON.stringify(payment),email,a.id,a.rev).run()
  return saved.meta.changes?json({ok:true}):fail('La venta ya cambió. Abre el comprobante otra vez.',409)
 }
 return fail('No encontrado.',404)
}
