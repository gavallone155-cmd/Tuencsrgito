const operationsId=x=>typeof x==='string'&&/^[a-f0-9-]{36}$/.test(x)
const operationsText=(x,n)=>typeof x==='string'&&x.trim().length<=n
const promoCode=x=>String(x??'').trim().toUpperCase()
const teamRoles=['owner','manager','cashier']
async function walletBalance(db,email){
 return email?(await db.prepare('SELECT max(0,coalesce(sum(cents),0)) AS total FROM wallet_entries WHERE email=?').bind(email).first()).total:0
}
async function checkoutCredits(db,a,customer,sub,shipping){
 const delivery=a.delivery?'delivery':'pickup'
 let discount=0,freeShipping=false
 const code=promoCode(a.promo)
 if(code){
  const offer=await db.prepare('SELECT * FROM shop_promotions WHERE code=? AND active=1').bind(code).first()
  if(!offer)return {error:'Ese código de promoción no está activo.'}
  if(offer.first_only){
   if(!customer)return {error:'Inicia sesión para usar la promoción de primer pedido.'}
   const previous=await db.prepare("SELECT id FROM shop_orders WHERE customer_account=? AND status<>'rejected' AND NOT EXISTS (SELECT 1 FROM sale_changes v WHERE v.sale_id=shop_orders.id AND v.action='void') AND (?=0 OR delivery='delivery' OR json_extract(items,'$[0].checkout.shipping') IS NOT NULL) LIMIT 1").bind(customer.email,offer.kind==='shipping'?1:0).first()
   if(previous)return {error:offer.kind==='shipping'?'Este cupón es para el primer envío.':'Este cupón es para el primer pedido.'}
  }
  if(offer.kind==='shipping'){
   if(delivery!=='delivery')return {error:'Elige envío para usar este cupón.'}
   freeShipping=true
   discount=shipping
  }else discount=offer.kind==='fixed'?Math.min(offer.amount,sub):Math.min(sub,Math.round(sub*offer.amount/100))
 }
 const total=sub+shipping-discount,balance=await walletBalance(db,customer?.email)
 const wallet=a.wallet===true?Math.min(total,balance):0
 return {delivery,sub,shipping,discount,freeShipping,code,total,balance,wallet,due:total-wallet}
}

async function rewardPolicy(db){
 return db.prepare('SELECT enabled,per_usd,goal,reward,revision FROM reward_policy WHERE id=1').first()
}
async function storeOperations(request,env,url,staff,ctx){
 const path=url.pathname.slice('/api/operations/'.length),db=env.DB,{role,email,owner}=staff
 if(request.method==='GET'){
  if(path==='loyalty'&&owner)return json(await rewardPolicy(db))
  if(path==='offers-key')return json({publicKey:(await pushKeys(env,true)).public_key})
  if(path==='tasks'&&teamRoles.includes(role)){
   const tasks=(await db.prepare('SELECT * FROM staff_tasks WHERE (?=1 OR assignee=?) ORDER BY complete,id DESC LIMIT 250').bind(owner?1:0,email).all()).results
   const team=owner?[...new Set([...ownEmails(env),...(await db.prepare('SELECT email FROM staff').all()).results.map(x=>x.email)])]:[]
   const display=person=>person&&normalizedEmail(person)===normalizedEmail(env.STORE_OWNER)?'Propietario':person
   return json({tasks:tasks.map(t=>({...t,assignee:display(t.assignee)})),team:team.map(display),viewer:display(email)})
  }
  if(path==='offers'&&owner)return json(await db.prepare('SELECT count(*) AS count FROM customer_offer_devices').first())
  if(path==='promotions'&&owner)return json({promotions:(await db.prepare('SELECT * FROM shop_promotions ORDER BY code').all()).results})
  if(path==='wallet'&&owner){
   const q=(url.searchParams.get('q')||'').trim().slice(0,120)
   const customers=(await db.prepare("SELECT c.email,c.first_name,c.last_name,max(0,coalesce((SELECT sum(w.cents) FROM wallet_entries w WHERE w.email=c.email),0)) AS balance,coalesce(l.points,0) AS points,coalesce(l.earned_cents,0) AS earned FROM shop_customers c LEFT JOIN loyalty_progress l ON l.email=c.email WHERE instr(lower(c.email||' '||c.first_name||' '||c.last_name),lower(?))>0 OR ?='' ORDER BY c.email LIMIT 80").bind(q,q).all()).results
   return json(customers)
  }
  return fail('Acceso restringido.',403)
 }
 if(request.method!=='POST'||request.headers.get('origin')!==url.origin||request.headers.get('content-type')!=='application/json')return fail('Acceso restringido.',403)
 const a=await request.json().catch(()=>null)
 if(!a||typeof a!=='object')return fail()
 if(path==='loyalty'){
  if(!owner)return fail('Acceso restringido.',403)
  const {enabled,per_usd,goal,reward,revision}=a
  if(typeof enabled!=='boolean'||![per_usd,goal,reward,revision].every(Number.isSafeInteger)||per_usd<1||per_usd>100||goal<1||goal>100000||reward<1||reward>100000||per_usd*reward>100*goal)return fail('Revisa los valores. La recompensa no puede superar el importe comprado.')
  const result=await db.prepare('UPDATE reward_policy SET enabled=?,per_usd=?,goal=?,reward=?,revision=revision+1,actor=? WHERE id=1 AND revision=?').bind(+enabled,per_usd,goal,reward,email,revision).run()
  if(!result.meta.changes)return fail('Otra persona cambió las reglas. Abre de nuevo Puntos de fidelidad.',409)
  return json(await rewardPolicy(db))
 }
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
  const person=normalizedEmail(a.assignee==='Propietario'?env.STORE_OWNER:a.assignee)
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
  const sent=await sendWebPushDevices(env,devices,{title:a.title.trim(),body:a.body.trim(),target:'/'},86400,d=>db.prepare('DELETE FROM customer_offer_devices WHERE endpoint=?').bind(d.endpoint).run())
  return json({sent,attempted:devices.length,next:results.length>20?page.at(-1).endpoint:null})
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
   db.prepare('DELETE FROM auth_sessions WHERE email=?').bind(person),
   db.prepare('DELETE FROM auth_invites WHERE email=?').bind(person)
  ])}catch{return fail('No se pudo crear el acceso o ya existe.',409)}
  return json({ok:true})
 }
 return fail('No encontrado.',404)
}
