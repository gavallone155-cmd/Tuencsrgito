function shopPin(p){
 return p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=85&&Math.abs(p.lng)<=180?{lat:p.lat,lng:p.lng}:null
}
function deliveryPrice(origin,dest){
 if(!origin||!dest)return null
 const r=Math.PI/180, a=Math.sin((dest.lat-origin.lat)*r/2)**2+Math.cos(origin.lat*r)*Math.cos(dest.lat*r)*Math.sin((dest.lng-origin.lng)*r/2)**2
 const km=12742*Math.asin(Math.sqrt(Math.min(1,a)))
 return {km:+km.toFixed(2),fee:Math.max(150,Math.round(55*km))}
}
const shopCookie=(token,age)=>'__Host-encarguito-shop='+token+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Lax'
const shopEmail=value=>/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)&&value.length<=180
const shopName=value=>typeof value==='string'&&value.trim().length>0&&value.trim().length<=70
const baseOrigin={lat:9.2925082,lng:-70.6199854}
const storeDefaults={tradeName:'Tu Encarguito USA',legalName:'',rif:'',address:'C.C. Lameda, local 10 · Valera, Trujillo',phone:'+58 412-5102502',email:''}
const storeFieldLengths={tradeName:120,legalName:180,rif:20,address:250,phone:36,email:180}
async function storeProfile(db){
 const row=await db.prepare("SELECT value FROM shop_settings WHERE key='store_profile'").first()
 return row?{...storeDefaults,...JSON.parse(row.value)}:{...storeDefaults}
}


async function onlineQuote(db,bagOnly=false){
 const settings=(await storeProfile(db)).deliverySettings||{}
 if(bagOnly&&settings.showBagBs!==true)return {}
 const mode=settings.rateMode||'USD'
 if(mode==='manual')return {mode,rate:settings.manualRate,date:settings.manualDate,source:'Tienda'}
 const quote=await bcvQuote(mode)
 return quote?{...quote,mode}:{mode}
}
function shopProof(value){
 if(typeof value!=='string'||value.length>950000)return null
 const match=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value)
 if(!match)return null
 let bytes
 try{bytes=Uint8Array.from(atob(match[2]),c=>c.charCodeAt(0))}catch{return null}
 const signature=String.fromCharCode(...bytes.slice(0,12))
 if(bytes.length<20||!(match[1]==='image/png'&&signature.startsWith('\x89PNG\r\n\x1a\n')||match[1]==='image/jpeg'&&signature.startsWith('\xff\xd8\xff')||match[1]==='image/webp'&&signature.startsWith('RIFF')&&signature.slice(8)==='WEBP'))return null
 return {type:match[1],data:match[2]}
}

const reviewPurchase="SELECT 1 FROM review_purchases p,json_each(p.items) j WHERE p.buyer=? AND json_extract(j.value,'$.id')=? LIMIT 1"
async function commerceRoute(request,env,url,staff,ctx){
 const path=url.pathname.slice('/api/shop/'.length),db=env.DB
 if(request.method==='GET'&&path==='quote')return json(await onlineQuote(db,url.searchParams.get('bag')==='1'))
 if(request.method==='GET'&&path==='config')return json({origin:baseOrigin,...(await storeProfile(db)).deliverySettings,zelle:(await db.prepare("SELECT value FROM shop_settings WHERE key='zelle'").first())?.value??env.STORE_ZELLE??''})
 if(request.method==='GET'&&path==='store-profile'){
  if(!staff.owner)return fail('Acceso restringido.',403)
  const zelle=(await db.prepare("SELECT value FROM shop_settings WHERE key='zelle'").first())?.value??env.STORE_ZELLE??''
  return json({profile:await storeProfile(db),baseOrigin,zelle})
 }
 if(request.method==='GET'&&path==='review'){
  if(!staff.owner)return fail('Solo administración puede revisar pagos.',403)
  return json((await db.prepare('SELECT id,created,email,name,method,CASE WHEN EXISTS (SELECT 1 FROM sale_changes c WHERE c.sale_id=shop_orders.id AND c.action=\'void\') THEN \'cancelled\' ELSE status END AS status,(SELECT json_extract(value,\'$.state\') FROM shop_settings WHERE key=\'ruta7:\'||shop_orders.id) AS ruta7,total_cents,items,proof IS NOT NULL AS has_proof,EXISTS (SELECT 1 FROM receipts r WHERE r.sale_id=shop_orders.id) AS has_sale FROM shop_orders ORDER BY created DESC LIMIT 200').all()).results)
 }
 if(request.method==='GET'&&path==='proof'){
  if(!staff.owner)return fail('Acceso restringido.',403)
  const row=await db.prepare('SELECT proof,proof_type FROM shop_orders WHERE id=?').bind(url.searchParams.get('id')||'').first()
  if(!row?.proof)return fail('Comprobante no disponible.',404)
  return new Response(Uint8Array.from(atob(row.proof),c=>c.charCodeAt(0)),{headers:{'content-type':row.proof_type,'cache-control':'private, no-store','x-content-type-options':'nosniff'}})
 }
 const token=request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-encarguito-shop=([a-f0-9]{64})(?:;|$)/)?.[1]
 const customer=token?await db.prepare('SELECT c.email,c.first_name,c.last_name FROM shop_sessions s JOIN shop_customers c ON c.email=s.email WHERE s.token_hash=? AND s.expires>?').bind(await sha(token),Date.now()).first()??null:null
 if(request.method==='GET'&&path==='ratings'){
  return json((await db.prepare('SELECT product,avg(stars) score,count(*) votes FROM verified_reviews GROUP BY product').all()).results)
 }
 if(request.method==='GET'&&path==='reviews'){
  const product=url.searchParams.get('product'),offset=Number(url.searchParams.get('offset')||0)
  if(!product||product.length>150||!Number.isSafeInteger(offset)||offset<0)return fail()
  const eligible=!!customer&&!!await db.prepare(reviewPurchase).bind(customer.email,product).first()
  const mine=eligible?await db.prepare('SELECT stars,comment FROM product_reviews WHERE product=? AND email=?').bind(product,customer.email).first():null
  const list=(await db.prepare('SELECT stars,comment,updated FROM verified_reviews WHERE product=? ORDER BY updated DESC,email LIMIT 11 OFFSET ?').bind(product,offset).all()).results
  return json({signedIn:!!customer,eligible,mine,list:list.slice(0,10),more:list.length>10})
 }
 if(request.method==='GET'&&path==='account'){
  const orders=customer?(await db.prepare('SELECT id,created,method,CASE WHEN EXISTS (SELECT 1 FROM sale_changes c WHERE c.sale_id=shop_orders.id AND c.action=\'void\') THEN \'cancelled\' ELSE status END AS status,(SELECT json_extract(value,\'$.state\') FROM shop_settings WHERE key=\'ruta7:\'||shop_orders.id) AS ruta7,total_cents,items FROM shop_orders WHERE customer_account=? ORDER BY created DESC LIMIT 50').bind(customer.email).all()).results:[]
  const rewards=customer?await db.prepare('SELECT points,earned_cents FROM loyalty_progress WHERE email=?').bind(customer.email).first():null
  let profile
  if(customer&&(url.searchParams.has('profile')||url.searchParams.has('delivery'))){
   const full=url.searchParams.has('profile')
   const saved=await db.prepare('SELECT places,revision,joined'+(full?',avatar':'')+' FROM customer_profiles WHERE email=?').bind(customer.email).first()
   profile={places:JSON.parse(saved?.places||'[]'),revision:saved?.revision||0}
   if(full){
    profile.avatar=saved?.avatar||''
    profile.joined=saved?.joined?.slice(0,10)||null
    profile.orders=(await db.prepare('SELECT count(*) n FROM shop_orders WHERE customer_account=?').bind(customer.email).first()).n
   }
  }
  return json({profile,customer,orders,policy:customer?await rewardPolicy(db):null,balance:await walletBalance(db,customer?.email),points:rewards?.points??0,earned:rewards?.earned_cents??0})
 }
 if(request.method!=='POST'||request.headers.get('origin')!==url.origin||request.headers.get('content-type')!=='application/json')return fail('Acceso restringido.',403)
 if(+(request.headers.get('content-length')||0)>1000000)return fail('El comprobante es demasiado grande.',413)
 const stream=request.body?.getReader()
 if(!stream)return fail()
 const chunks=[];let size=0
 for(;;){
  const {done,value}=await stream.read()
  if(done)break
  size+=value.length
  if(size>1000000){await stream.cancel();return fail('El comprobante es demasiado grande.',413)}
  chunks.push(value)
 }
 let a
 try{a=JSON.parse(await new Blob(chunks).text())}catch{return fail()}
 if(!a||typeof a!=='object')return fail()
 if(path==='profile'){
  if(!customer)return fail('Inicia sesión para guardar los cambios.',401)
  if(!Number.isSafeInteger(a.revision)||a.revision<0||a.account!==customer.email)return fail('Vuelve a abrir tu perfil.',409)
  const email=customer.email
  const ops=[db.prepare('INSERT OR IGNORE INTO customer_profiles(email) VALUES(?)').bind(email)]
  if(a.mode==='identity'){
   if(!shopName(a.first_name)||!shopName(a.last_name))return fail('Escribe tu nombre y apellido.')
   if(typeof a.avatar!=='string'||a.avatar.length>180000||a.avatar&&!/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(a.avatar))return fail('Elige una foto válida.')
   ops.push(db.prepare('UPDATE shop_customers SET first_name=?,last_name=? WHERE email=? AND EXISTS (SELECT 1 FROM customer_profiles WHERE email=? AND revision=?)').bind(a.first_name.trim(),a.last_name.trim(),email,email,a.revision))
   ops.push(db.prepare('UPDATE customer_profiles SET avatar=?,revision=revision+1 WHERE email=? AND revision=?').bind(a.avatar,email,a.revision))
  }else if(a.mode==='places'){
   if(!Array.isArray(a.places)||a.places.length>10)return fail('Puedes guardar hasta 10 ubicaciones.')
   const places=[]
   for(const place of a.places){
    const pin=shopPin(place)
    if(!pin||!shopName(place.label)||typeof place.address!=='string'||place.address.trim().length<5||place.address.length>300||
       typeof place.phone!=='string'||!/^\+?[0-9 ().-]{7,30}$/.test(place.phone)||place.phone.replace(/\D/g,'').length<7)return fail('Revisa el nombre, teléfono, dirección y punto en el mapa.')
    places.push({...pin,label:place.label.trim(),phone:place.phone.trim(),address:place.address.trim()})
   }
   ops.push(db.prepare('UPDATE customer_profiles SET places=?,revision=revision+1 WHERE email=? AND revision=?').bind(JSON.stringify(places),email,a.revision))
  }else return fail()
  const results=await db.batch(ops)
  return results.at(-1).meta.changes?json({ok:true}):fail('El perfil cambió. Vuelve a abrir Más antes de editar.',409)
 }
 if(path==='product-review'){
  if(!customer)return fail('Inicia sesión para calificar.',401)
  if(typeof a.product!=='string'||!a.product||a.product.length>150)return fail()
  if(a.remove===true){
   await db.prepare('DELETE FROM product_reviews WHERE product=? AND email=?').bind(a.product,customer.email).run()
   return json({ok:true})
  }
  if(!Number.isInteger(a.stars)||a.stars<1||a.stars>5||typeof a.comment!=='string'||a.comment.length>500||a.comment.includes('\0'))return fail('Elige de una a cinco estrellas y escribe hasta 500 caracteres.')
  const result=await db.prepare(`INSERT INTO product_reviews(product,email,stars,comment,updated)
   SELECT ?,?,?,?,? WHERE EXISTS (${reviewPurchase})
   ON CONFLICT(product,email) DO UPDATE SET stars=excluded.stars,comment=excluded.comment,updated=excluded.updated`)
   .bind(a.product,customer.email,a.stars,a.comment.trim(),new Date().toISOString(),customer.email,a.product).run()
  return result.meta.changes?json({ok:true}):fail('Necesitas una compra confirmada de este producto.',403)
 }
 if(path==='store-profile'){
  if(!staff.owner)return fail('Acceso restringido.',403)
  const profile={deliverySettings:(await storeProfile(db)).deliverySettings||{}}
  if(a.showBagBs!==undefined){
   if(typeof a.showBagBs!=='boolean')return fail('Revisa la opción del subtotal en bolívares.')
   profile.deliverySettings.showBagBs=a.showBagBs
  }
  if(a.rateMode!==undefined){
   if(!['USD','EUR','manual'].includes(a.rateMode))return fail('Selecciona una tasa válida.')
   const settings=profile.deliverySettings
   if(a.rateMode==='manual'){
    const value=String(a.manualRate??'').trim().replace(',','.')
    if(!/^\d+(?:\.\d{1,8})?$/.test(value)||Number(value)<=0||Number(value)>1e9)return fail('Indica una tasa mayor que cero con hasta 8 decimales.')
    if(settings.rateMode!=='manual'||settings.manualRate!==Number(value))settings.manualDate=bcvDay()
    settings.manualRate=Number(value)
   }else{delete settings.manualRate;delete settings.manualDate}
   settings.rateMode=a.rateMode
  }
  if(a.origin){
   let point
   try{point=shopPin(JSON.parse(a.origin))}catch{}
   if(!point)return fail('Marca la ubicación correcta de la tienda.')
   profile.deliverySettings.origin=point
  }
  if(typeof a.ves==='string')profile.deliverySettings.ves=a.ves.trim().slice(0,240)
  for(const [field,limit] of Object.entries(storeFieldLengths)){
   if(typeof a[field]!=='string'||a[field].trim().length>limit)return fail('Revisa los datos de la tienda.')
   profile[field]=a[field].trim()
  }
  if(!profile.tradeName)return fail('Escribe el nombre comercial.')
  if(profile.email&&!shopEmail(profile.email))return fail('Revisa el correo de la tienda.')
  if(profile.phone&&!/^[+\d().\s-]{6,36}$/.test(profile.phone))return fail('Revisa el número de contacto.')
  if(profile.rif){
   const rif=profile.rif.toUpperCase().replace(/[\s-]/g,'')
   if(!/^[VEJGPC]\d{9}$/.test(rif))return fail('Escribe el RIF con su letra y 9 números, por ejemplo J-12345678-9.')
   profile.rif=rif[0]+'-'+rif.slice(1,9)+'-'+rif[9]
  }
  if(typeof a.zelle!=='string'||a.zelle.trim().length>180)return fail('Revisa los datos de Zelle.')
  const setting=db.prepare('INSERT INTO shop_settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
  // Prepare separate statements so both values can be committed together.
  await db.batch([
   setting.bind('store_profile',JSON.stringify(profile)),
   db.prepare("INSERT INTO shop_settings VALUES('zelle',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(a.zelle.trim())
  ])
  return json({profile,zelle:a.zelle.trim()})
 }
 if(path==='config'){
  if(!staff.owner)return fail('Acceso restringido.',403)
  if(typeof a.zelle!=='string'||a.zelle.trim().length>180)return fail('Revisa los datos de Zelle.')
  await db.prepare("INSERT INTO shop_settings VALUES('zelle',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(a.zelle.trim()).run()
  return json({ok:true})
 }
 if(path==='review'){
  if(!staff.owner)return fail('Solo administración puede revisar pagos.',403)
  if(!['confirmed','rejected'].includes(a.status))return fail()
  if(a.status==='confirmed')return confirmWebSale(db,a,staff.email)
  const result=await db.prepare('UPDATE shop_orders SET status=?,reviewed_by=?,reviewed_at=? WHERE id=? AND status=\'pending\'').bind(a.status,staff.email,new Date().toISOString(),String(a.id||'')).run()
  return result.meta.changes?json({ok:true}):fail('El pedido ya fue revisado o no existe.',409)
 }
 if(path==='logout'){
  if(token)await db.prepare('DELETE FROM shop_sessions WHERE token_hash=?').bind(await sha(token)).run()
  return Response.json({ok:true},{headers:{'set-cookie':shopCookie('',0),'cache-control':'no-store'}})
 }
 if(path==='register'||path==='login'){
  if(!env.AUTH_PEPPER||env.AUTH_PEPPER.length<32)return fail('El acceso todavía no está disponible.',503)
  const email=normalizedEmail(a.email)
  if(!await rateLimit(request,env,'shop-'+path))return fail('Espera 15 minutos y vuelve a intentar.',429)
  if(!shopEmail(email)||!passwordOK(a.password))return fail('Revisa el correo y la contraseña de al menos 8 caracteres.')
  if(path==='register'){
   if(!shopName(a.first_name)||!shopName(a.last_name))return fail('Escribe nombre y apellido.')
   const result=await db.prepare('INSERT OR IGNORE INTO shop_customers VALUES(?,?,?,?)').bind(email,a.first_name.trim(),a.last_name.trim(),await passHash(a.password,env.AUTH_PEPPER)).run()
   if(!result.meta.changes)return fail('Ese correo ya tiene cuenta. Inicia sesión.',409)
  }else{
   const row=await db.prepare('SELECT password_hash FROM shop_customers WHERE email=?').bind(email).first()
   if(!await checkPassword(a.password,row?.password_hash,env.AUTH_PEPPER))return fail('Correo o contraseña incorrectos.',403)
  }
  const session=randomToken(),age=7*86400
  await db.batch([db.prepare('DELETE FROM shop_sessions WHERE expires<=?').bind(Date.now()),db.prepare('INSERT INTO shop_sessions VALUES(?,?,?)').bind(await sha(session),email,Date.now()+age*1000)])
  return Response.json({ok:true},{headers:{'set-cookie':shopCookie(session,age),'cache-control':'no-store'}})
 }
 const preview=path==='checkout-summary'
 if(path!=='order'&&!preview)return fail('No encontrado.',404)
 if(!preview&&!customer)return fail('Inicia sesión o crea tu cuenta para enviar el pedido y acumular puntos.',401)
 if(!preview&&!await rateLimit(request,env,'shop-order'))return fail('Espera 15 minutos y vuelve a intentar.',429)
 const email=customer?.email,name=customer?customer.first_name+' '+customer.last_name:''
 if(!Array.isArray(a.lines)||!a.lines.length||a.lines.length>18)return fail('Revisa los productos de tu bolsa.')
 if(!preview&&(!shopEmail(email)||!name||name.length>141||!['store','zelle','mobile','transferBs','wallet'].includes(a.method)||!/^[0-9a-f-]{36}$/.test(a.id)))return fail('Completa los datos del pedido.')
 const items=await inventory(db),seen=new Set(),lines=[]
 for(const line of a.lines){
  const item=items.get(line?.id),qty=line?.q
  if(!item||seen.has(item.id)||!Number.isInteger(qty)||qty<1||qty>99||item.stock!==null&&qty>item.stock)return fail('Revisa la disponibilidad y las cantidades.',409)
  seen.add(item.id)
  lines.push({id:item.id,name:item.n,q:qty,cents:Math.round((item.promo??item.p)*100)})
 }
 // Store the immutable checkout details alongside the first order line, including legacy-compatible payment metadata.
 const checkout={method:a.method}
 if(a.delivery){
  const point=shopPin(a.delivery),phone=String(a.delivery.phone||'').trim(),address=String(a.delivery.address||'').trim()
  if(!point||!preview&&(!/^\+?[0-9 ().-]{7,30}$/.test(phone)||phone.replace(/\D/g,'').length<7||address.length<5||address.length>300))return fail('Completa ubicación, dirección y teléfono del delivery.')
  const origin=(await storeProfile(db)).deliverySettings?.origin||baseOrigin
  const quote=deliveryPrice(origin,point)
  if(!quote&&a.method!=='store')return fail('Espera a que la tienda confirme el costo de envío antes de pagar.')
  checkout.shipping={...point,phone,address,origin,fee:quote?.fee??null,km:quote?.km??null}
 }
 const subtotal=lines.reduce((sum,line)=>sum+line.cents*line.q,0)
 const credits=await checkoutCredits(db,a,customer,subtotal,checkout.shipping?.fee||0)
 if(credits.error)return fail(credits.error,409)
 const {total,discount,wallet,due,code,delivery}=credits
 if(preview)return json(credits)
 const adjusted=Boolean(code||a.wallet)
 if(total!==a.total||(adjusted&&due!==a.due))return fail('Cambió el precio o el saldo. Actualiza el resumen del pedido.',409)
 if(a.method==='wallet'&&(!adjusted||due!==0))return fail('Todavía queda un monto por pagar.',409)
 if(adjusted&&due===0)checkout.method=wallet?'wallet':'complimentary'
 const proof=due>0&&a.method!=='store'?shopProof(a.proof):null
 if(due>0&&a.method!=='store'&&!proof)return fail('Adjunta una captura JPG, PNG o WebP de menos de 700 KB.')
 if(adjusted)Object.assign(checkout,{discount,wallet,due,code,freeShipping:credits.freeShipping})
 if(due>0&&['mobile','transferBs'].includes(a.method)){
  if(!a.quote)return fail('Actualiza la bolsa para consultar la tasa antes de pagar.',409)
  const quote=await onlineQuote(db)
  if(!quote.rate||quote.mode!==a.quote.mode||quote.rate!==a.quote.rate)return fail('Cambió la tasa o no está disponible. Si ya pagaste, contacta a la tienda sin repetir el pago.',409)
  checkout.quote={...quote,bsCents:Math.round(due*quote.rate)}
 }
 lines[0].checkout=checkout
 let result
 try{
  result=await db.prepare("INSERT OR IGNORE INTO shop_orders(id,created,email,name,customer_account,method,status,total_cents,items,proof,proof_type,delivery,shipping_cents,discount_cents,promo_code,wallet_cents) VALUES(?,?,?,?,?,?,'pending',?,?,?,?,?,?,?,?,?)").bind(a.id,new Date().toISOString(),email,name,customer?.email||null,checkout.method==='zelle'?'zelle':'store',total,JSON.stringify(lines),proof?.data||null,proof?.type||null,delivery,credits.shipping,discount,code,wallet).run()
 }catch(error){
  if(!/wallet_balance|promotion_unavailable/.test(error.message))throw error
  return fail('El saldo o el cupón cambiaron. Actualiza el resumen.',409)
 }
 if(!result.meta.changes)return fail('Este pedido ya fue enviado. Conserva su referencia '+a.id.slice(0,8).toUpperCase()+'.',409)
 queueAdminPush(ctx,env,'order')
 return json({id:a.id,total,wallet,due,status:'pending'},201)
}

// One server-to-server credential, scoped to deliveries. Only the owner can issue it.
const rutaBase='/api/ruta7/v1'
const rutaGuide=`Tu Encarguito → Ruta 7 · v1
Base https://www.tuencargito.com/api/ruta7/v1
Prueba GET /ejemplo (datos ficticios, nunca despachar).
Producción desde el servidor con Authorization: Bearer <RUTA7_TOKEN>
GET /envios cada 15 s. Por cada evento crear, guardar en Ruta 7 una sola vez por id y mostrar en despacho. No cobrar al destinatario. Los envíos manuales no representan ventas. Tarifa en centavos USD de la tienda, no es cotización de Ruta 7.
POST /estado con Content-Type: application/json
{"id":"ID_DE_TIENDA","estado":"recibido"}
Luego asignado → en_camino → entregado. Puede enviar cancelado antes de entregar. Si llega evento cancelar, detener el despacho y confirmar cancelado. Reintentar errores de red con el mismo id. No crear dos viajes.
Los eventos se repiten hasta confirmarlos. Máximo 50 por consulta. 401 clave inválida, 404 envío inexistente, 409 transición inválida. No registrar teléfonos, direcciones o claves en logs. Usar solo para la integración de esta tienda.
Con permiso de catálogo y ventas, consultar GET /catalogo cada 60 s. Repetir con ?desde=REVISION. Sincronizar por id, stock null indica cantidad no controlada. Por cada venta pagada en Ruta 7, POST /ventas con {"pedido":"R7-123","estado":"pagada","productos":[{"id":"ID_CATALOGO","cantidad":1}],"total_centavos":12000}. USD de mercancía con oferta, sin envío ni comisión. 201 creada, 200 repetida, 409 revisar. No reenviar ventas de Tu Encarguito. Los envíos manuales llevan manual=true y usan /envios y /estado sin crear venta.
Vincular los id con la tienda existente de Tu Encarguito en Ruta 7. No duplicar productos por nombre. Respuesta de /catalogo en productos[] con id, nombre, marca, categoria, codigo, precio_centavos, oferta_centavos, stock, disponible y fotos. Los precios y ofertas ya vienen divididos entre 0,85 y redondeados por unidad. NO aplicar recargo adicional. Usar oferta_centavos si no es null. Conservar revision para ?desde=. Si sin_cambios=true, conservar el catálogo anterior.
Usar el mismo pedido en cada reintento. 403 requiere habilitar catálogo y ventas. Ante 409 revisar antes de volver a enviar. No registrar ventas pendientes ni delivery como mercancía. Las devoluciones se concilian manualmente.`
async function rutaAdmin(req,db){
 const config=await db.prepare("SELECT value FROM shop_settings WHERE key='ruta7_key'").first()
 if(req.method==='GET')return rutaPanel(db,!!config)
 const body=await req.json().catch(()=>null)
 if(body?.action==='manual'&&config)return rutaManual(db,body)
 if(body?.action==='market'&&config&&typeof body.enabled==='boolean'){
  if(body.enabled)await db.prepare("INSERT OR REPLACE INTO shop_settings(key,value) SELECT 'r7_market',value FROM shop_settings WHERE key='ruta7_key'").run()
  else await db.prepare("DELETE FROM shop_settings WHERE key='r7_market'").run()
  return json({ok:true})
 }
 if(body?.action==='revoke'){
  await db.prepare("DELETE FROM shop_settings WHERE key IN ('ruta7_key','r7_market')").run()
  return json({enabled:false})
 }
 if(body?.action!=='create'||config)return fail('Ya hay una clave o la solicitud es inválida.',409)
 const token='r7_'+randomToken()
 const result=await db.prepare("INSERT OR IGNORE INTO shop_settings(key,value) VALUES('ruta7_key',?)").bind(await sha(token)).run()
 return result.meta.changes?json({enabled:true,token},201):fail('Ya existe una clave.',409)
}
async function rutaConnector(req,db,path){
 if(req.method==='GET'&&path===rutaBase)return new Response(rutaGuide,{headers:{'content-type':'text/plain;charset=utf-8'}})
 if(req.method==='GET'&&path===rutaBase+'/ejemplo')return json({prueba:true,eventos:[{evento:'crear',id:'demo-001',confirmado:'2026-12-01T12:00:00Z',retiro:{lat:9.29,lng:-70.62,direccion:'Tienda de prueba'},destino:{lat:9.28,lng:-70.61,direccion:'Dirección ficticia',nombre:'Prueba',telefono:'00000000000'},tarifa_centavos:150,cobrar_centavos:0}]})
 const token=req.headers.get('authorization')?.match(/^Bearer (r7_[a-f0-9]{64})$/i)?.[1]
 if(!token)return fail('Falta la clave de Ruta 7.',401)
 const key=await sha(token)
 const active=await db.prepare("SELECT value FROM shop_settings WHERE key='ruta7_key'").first()
 if(!active||!same(active.value,key))return fail('Clave inválida.',401)
 if(path===rutaBase+'/catalogo'||path===rutaBase+'/ventas'){
  if(!await db.prepare("SELECT 1 FROM shop_settings WHERE key='r7_market' AND value=?").bind(key).first())return fail('Activa catálogo y ventas en el panel.',403)
  if(path===rutaBase+'/catalogo'&&req.method==='GET')return rutaCatalog(db,req)
  if(path===rutaBase+'/ventas'&&req.method==='POST'&&req.headers.get('content-type')?.split(';')[0]==='application/json')return rutaSale(db,await req.json().catch(()=>null),key)
  return fail()
 }
 const voided="EXISTS(SELECT 1 FROM sale_changes c WHERE c.sale_id=o.id AND c.action='void')"
 if(req.method==='GET'&&path===rutaBase+'/envios'){
  const rows=(await db.prepare(`SELECT o.id,o.name,o.reviewed_at,json_extract(o.items,'$[0].checkout.shipping') AS shipping,
   json_extract(q.value,'$.address') AS address,${voided} AS cancelled
   FROM shop_settings q JOIN shop_orders o ON o.id=substr(q.key,7)
   WHERE q.key GLOB 'ruta7:*' AND o.status='confirmed' AND
   (json_extract(q.value,'$.state')='pendiente' OR (json_extract(q.value,'$.state') NOT IN ('cancelado','entregado') AND ${voided}))
   ORDER BY o.reviewed_at,o.id LIMIT 50`).all()).results
  const manual=(await db.prepare("SELECT value FROM shop_settings WHERE key GLOB 'r7manual:*' AND json_extract(value,'$.state')='pendiente' ORDER BY json_extract(value,'$.created') LIMIT 50").all()).results.map(r=>{
   const m=JSON.parse(r.value)
   return {evento:'crear',id:m.id,confirmado:m.created,retiro:m.retiro,destino:m.destino,tarifa_centavos:m.tarifa_centavos,cobrar_centavos:0,manual:true}
  })
  return json({prueba:false,eventos:rows.map(o=>{
   if(o.cancelled)return {evento:'cancelar',id:o.id}
   const d=JSON.parse(o.shipping)
   return {evento:'crear',id:o.id,confirmado:o.reviewed_at,retiro:{...d.origin,direccion:o.address},destino:{lat:d.lat,lng:d.lng,direccion:d.address,nombre:o.name,telefono:d.phone},tarifa_centavos:d.fee,cobrar_centavos:0}
  }).concat(manual).sort((a,b)=>(a.confirmado||'').localeCompare(b.confirmado||'')).slice(0,50)})
 }
 if(req.method!=='POST'||path!==rutaBase+'/estado')return fail('Ruta no encontrada.',404)
 if(req.headers.get('content-type')?.split(';')[0]!=='application/json')return fail()
 const {id,estado}=await req.json().catch(()=>null)||{}
 const transitions={pendiente:['recibido','cancelado'],recibido:['asignado','cancelado'],asignado:['en_camino','cancelado'],en_camino:['entregado','cancelado'],entregado:[],cancelado:[]}
 if(typeof id!=='string'||!id||id.length>100||typeof estado!=='string'||!Object.hasOwn(transitions,estado)||estado==='pendiente')return fail()
 const isManual=id.startsWith('manual-')
 const queueKey=isManual?'r7manual:'+id.slice(7):'ruta7:'+id
 const row=isManual?await db.prepare("SELECT value FROM shop_settings WHERE key=?").bind(queueKey).first():await db.prepare(`SELECT q.value,${voided} AS cancelled FROM shop_orders o JOIN shop_settings q ON q.key='ruta7:'||o.id WHERE o.id=?`).bind(id).first()
 if(!row)return fail('Envío no encontrado.',404)
 const old=JSON.parse(row.value)
 if(row.cancelled&&estado!=='cancelado')return fail('Pedido anulado.',409)
 if(old.state===estado)return json({ok:true})
 if(!transitions[old.state].includes(estado))return fail('Cambio de estado inválido.',409)
 const result=await db.prepare(`UPDATE shop_settings SET value=? WHERE key=? AND value=? AND EXISTS(SELECT 1 FROM shop_settings WHERE key='ruta7_key' AND value=?) AND (?='cancelado' OR NOT EXISTS(SELECT 1 FROM sale_changes WHERE sale_id=? AND action='void'))`).bind(JSON.stringify({...old,state:estado,updated:new Date().toISOString()}),queueKey,row.value,key,estado,id).run()
 return result.meta.changes?json({ok:true}):fail('Estado modificado, vuelve a consultar.',409)
}

// Separate permission for the marketplace. Existing delivery-only credentials cannot import sales.
async function rutaPanel(db,enabled){
 const profile=await storeProfile(db)
 const manual=await db.prepare("SELECT value FROM shop_settings WHERE key GLOB 'r7manual:*' ORDER BY json_extract(value,'$.created') DESC LIMIT 50").all()
 const sales=await db.prepare("SELECT s.id,s.created,s.total,s.items,json_extract(s.payment_json,'$.rutaOrder') AS referencia,json_extract(s.payment_json,'$.rutaNetCents') AS netCents,EXISTS(SELECT 1 FROM sale_changes c WHERE c.sale_id=s.id AND c.action='void') AS anulada FROM sales s WHERE seller='Ruta 7' ORDER BY created DESC LIMIT 50").all()
 return json({enabled,market:enabled&&!!await db.prepare("SELECT 1 FROM shop_settings WHERE key='r7_market'").first(),
  pickup:{...profile.deliverySettings?.origin||baseOrigin,direccion:profile.address||storeDefaults.address},
  manual:manual.results.map(r=>JSON.parse(r.value)),sales:sales.results})
}
async function rutaManual(db,b){
 if(!/^[a-f0-9-]{36}$/.test(b.id||'')||typeof b.id!=='string')return fail()
 const dest=shopPin(b.destino),d=b.destino
 if(!dest||!shopName(d.nombre)||typeof d.telefono!=='string'||!/^\+?[0-9 ().-]{7,30}$/.test(d.telefono)||d.telefono.replace(/\D/g,'').length<7||typeof d.direccion!=='string'||d.direccion.trim().length<5||d.direccion.length>300)return fail('Marca el destino y completa los datos de entrega.')
 const profile=await storeProfile(db),origin=profile.deliverySettings?.origin||baseOrigin
 const retiro={...origin,direccion:profile.address||storeDefaults.address}
 if(b.retiro?.lat!==origin.lat||b.retiro?.lng!==origin.lng||b.retiro?.direccion!==retiro.direccion)return fail('Cambió la salida. Abre de nuevo el formulario.',409)
 const data={id:'manual-'+b.id,created:new Date().toISOString(),state:'pendiente',retiro,destino:{...dest,nombre:d.nombre.trim(),telefono:d.telefono,direccion:d.direccion.trim()},tarifa_centavos:deliveryPrice(origin,dest).fee}
 const key='r7manual:'+b.id
 const result=await db.prepare("INSERT OR IGNORE INTO shop_settings(key,value) SELECT ?,? WHERE EXISTS(SELECT 1 FROM shop_settings WHERE key='ruta7_key')").bind(key,JSON.stringify(data)).run()
 if(!result.meta.changes){
  const existing=await db.prepare('SELECT value FROM shop_settings WHERE key=?').bind(key).first()
  if(!existing||JSON.stringify(JSON.parse(existing.value).destino)!==JSON.stringify(data.destino))return fail('Revisa la conexión o el envío anterior.',409)
 }
 return json({ok:true,id:data.id})
}
// Round once per unit in integer cents. Never change store/POS prices.
const rutaPrice=value=>Math.round(Math.round(value*100)*100/85)
async function rutaCatalog(db,req){
 const items=await inventory(db)
 const products=Array.from(items.values(),x=>({
  id:x.id,nombre:x.n,marca:x.brand||'',categoria:x.c,codigo:x.barcode||null,
  precio_centavos:rutaPrice(x.p),oferta_centavos:x.promo==null?null:rutaPrice(x.promo),
  stock:x.stock,disponible:x.stock!==0,
  fotos:[...new Set([x.img,...(x.extra||[])].filter(Boolean))].map(src=>new URL(src,req.url).href)
 }))
 const revision=await sha(JSON.stringify(products))
 return json(new URL(req.url).searchParams.get('desde')===revision?{revision,sin_cambios:true}:{revision,moneda:'USD',precios_finales:true,divisor_aplicado:0.85,productos:products})
}
async function rutaSale(db,b,key){
 if(typeof b?.pedido!=='string'||!/^[a-zA-Z0-9_.:-]{1,90}$/.test(b.pedido)||b.estado!=='pagada'||!Array.isArray(b.productos)||!b.productos.length||b.productos.length>30||!Number.isSafeInteger(b.total_centavos)||b.total_centavos<1)return fail('Revisa la venta pagada.')
 const list=[],seen=new Set()
 for(const p of b.productos){
  if(typeof p?.id!=='string'||p.id.length>100||seen.has(p.id)||!Number.isInteger(p.cantidad)||p.cantidad<1||p.cantidad>99)return fail('Producto o cantidad inválidos.')
  seen.add(p.id);list.push({id:p.id,q:p.cantidad})
 }
 list.sort((a,b)=>a.id.localeCompare(b.id))
 const hash=await sha('tuencarguito:ruta7:'+b.pedido)
 const id=hash.slice(0,8)+'-'+hash.slice(8,12)+'-'+hash.slice(12,16)+'-'+hash.slice(16,20)+'-'+hash.slice(20,32)
 const fingerprint=await sha(JSON.stringify([list,b.total_centavos]))
 async function duplicate(){
  const prior=await db.prepare("SELECT payment_json,EXISTS(SELECT 1 FROM sale_changes WHERE sale_id=sales.id AND action='void') AS cancelled FROM sales WHERE id=?").bind(id).first()
  if(!prior)return null
  if(prior.cancelled||JSON.parse(prior.payment_json||'{}').rutaFingerprint!==fingerprint)return fail('Referencia anulada o con datos distintos.',409)
  return json({ok:true,id,repetida:true})
 }
 const previous=await duplicate()
 if(previous)return previous
 const items=await inventory(db),lines=[],changes=[]
 let total=0,margin=0,known=true
 for(const l of list){
  const x=items.get(l.id)
  if(!x||x.stock!==null&&x.stock<l.q)return (await duplicate())||fail('Inventario insuficiente. Actualiza el catálogo.',409)
  const cents=rutaPrice(x.promo??x.p)
  total+=cents*l.q
  if(x.cost==null)known=false
  else margin+=(cents-Math.round(x.cost*100))*l.q
  lines.push({id:x.id,n:x.n,q:l.q,price:cents/100,stockDebited:x.stock!==null})
  if(x.stock!==null)changes.push(db.prepare('UPDATE products SET stock=CASE WHEN rev=? AND stock>=? THEN stock-? ELSE -1 END,rev=rev+1 WHERE id=?').bind(x.rev,l.q,l.q,x.id))
  else changes.push(db.prepare('UPDATE products SET stock=-1 WHERE id=? AND stock IS NOT NULL').bind(x.id))
 }
 if(total!==b.total_centavos)return fail('El importe de productos cambió. Revisa la venta.',409)
 const estimatedFee=Math.round(total*15/100)
 const payment={currency:'USD',amount:total/100,channel:'ruta7',rutaFeeCents:estimatedFee,rutaNetCents:total-estimatedFee,reference:b.pedido,rutaOrder:b.pedido,rutaFingerprint:fingerprint,store:await storeProfile(db)}
 // A failed insert or stock check rolls the entire D1 batch back, including retries.
 const insert=db.prepare("INSERT INTO sales(id,created,items,total,method,seller,margin,payment_json,subtotal,discount) VALUES(?,?,?,(SELECT ? FROM shop_settings a JOIN shop_settings m ON m.key='r7_market' AND m.value=a.value WHERE a.key='ruta7_key' AND a.value=?),'Ruta 7','Ruta 7',?,?,?,0)").bind(id,new Date().toISOString(),JSON.stringify(lines),total/100,key,known?(margin-estimatedFee)/100:null,JSON.stringify(payment),total/100)
 try{
  await db.batch([insert,...changes,db.prepare('INSERT INTO receipts(sale_id) VALUES(?)').bind(id)])
 }catch{return (await duplicate())||fail('No se registró la venta. Revisa el inventario y la conexión.',409)}
 return json({ok:true,id,repetida:false},201)
}
