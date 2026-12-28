import { buildPushPayload } from '@block65/webcrypto-web-push'

const pushEncoding=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
const pushDecoding=value=>Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
const pushSealKey=async pepper=>crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',enc.encode('tu-encarguito:web-push:v1:'+pepper)),'AES-GCM',false,['encrypt','decrypt'])

async function pushKeys(env,create=false){
 let row=await env.DB.prepare('SELECT public_key,sealed_key FROM admin_push_keys WHERE id=1').first()
 if(!row&&create){
  if(!env.AUTH_PEPPER||env.AUTH_PEPPER.length<32)throw Error('Falta configurar el acceso seguro.')
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
  const publicKey=pushEncoding(new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey)))
  const privateKey=(await crypto.subtle.exportKey('jwk',pair.privateKey)).d
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const sealed=await crypto.subtle.encrypt({name:'AES-GCM',iv},await pushSealKey(env.AUTH_PEPPER),enc.encode(privateKey))
  await env.DB.prepare('INSERT OR IGNORE INTO admin_push_keys VALUES(1,?,?)').bind(publicKey,pushEncoding(iv)+'.'+pushEncoding(new Uint8Array(sealed))).run()
  row=await env.DB.prepare('SELECT public_key,sealed_key FROM admin_push_keys WHERE id=1').first()
 }
 return row
}
function validPushEndpoint(value){
 if(typeof value!=='string'||value.length>1900||!URL.canParse(value))return false
 const url=new URL(value)
 return url.protocol==='https:'&&!url.port&&!url.username&&!url.password&&!url.hash&&
  (['fcm.googleapis.com','updates.push.services.mozilla.com','push.services.mozilla.com','web.push.apple.com'].includes(url.hostname)||url.hostname.endsWith('.push.apple.com')||url.hostname.endsWith('.notify.windows.com'))
}
function validSubscription(s){
 if(!validPushEndpoint(s?.endpoint)||!/^[A-Za-z0-9_-]{87}$/.test(s?.keys?.p256dh??'')||!/^[A-Za-z0-9_-]{22}$/.test(s?.keys?.auth??''))return false
 return pushDecoding(s.keys.p256dh)[0]===4
}
const pushMessages={
 conversation:{title:'Tienes una nueva conversación',body:'Abre Mensajes para responder.',target:'/admin#chat'},
 handoff:{title:'Un cliente quiere hablar contigo',body:'Abre Mensajes para atender su consulta.',target:'/admin#chat'},
 message:{title:'Tienes un nuevo mensaje',body:'Abre Mensajes para responder.',target:'/admin#chat'},
 order:{title:'Tienes una nueva orden',body:'Revisa el pedido en el administrador.',target:'/admin#web-orders'},
 task:{title:'Tienes una tarea nueva',body:'Abre Mis tareas para ver la asignación.',target:'/admin#tasks'},
 activation:{title:'Tu Encarguito',body:'Activaste las notificaciones de Tu Encarguito.',target:'/admin#avisos'},
 test:{title:'Prueba de Tu Encarguito',body:'Los avisos del chat llegan a este dispositivo.',target:'/admin#avisos'}
}
async function sendAdminPush(env,kind,onlyEmail='',onlyEndpoint=''){
 const owners=ownEmails(env)
 const {results}=await env.DB.prepare("SELECT d.email,d.subscription,d.endpoint,s.role FROM admin_push_devices d LEFT JOIN staff s ON s.email=d.email WHERE (?='' OR d.email=?) AND (?='' OR d.endpoint=?) ORDER BY d.updated DESC LIMIT 60").bind(onlyEmail,onlyEmail,onlyEndpoint,onlyEndpoint).all()
 const devices=results.filter(d=>owners.includes(d.email)||(kind!=='order'&&d.role==='manager')||(['activation','test','task'].includes(kind)&&d.role==='cashier'))
 return sendWebPushDevices(env,devices,pushMessages[kind],kind==='order'?3600:600,device=>
  env.DB.prepare('DELETE FROM admin_push_devices WHERE endpoint=? AND email=?').bind(device.endpoint,device.email).run())
}
async function sendWebPushDevices(env,devices,payload,ttl,onExpired){
 if(!devices.length)return 0
 const key=await pushKeys(env)
 if(!key)return 0
 const [iv,cipher]=key.sealed_key.split('.')
 const privateKey=new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:pushDecoding(iv)},await pushSealKey(env.AUTH_PEPPER),pushDecoding(cipher)))
 const vapid={subject:'https://www.tuencargito.com/',publicKey:key.public_key,privateKey}
 const message={data:JSON.stringify(payload),options:{ttl,urgency:'high'}}
 const resultsSent=await Promise.allSettled(devices.map(async device=>{
  const subscription=JSON.parse(device.subscription)
  if(!validSubscription(subscription)||subscription.endpoint!==device.endpoint)return false
  const data=await buildPushPayload(message,subscription,vapid)
  const response=await fetch(device.endpoint,{...data,redirect:'error',signal:AbortSignal.timeout(6000)})
  if(response.status===404||response.status===410)await onExpired(device)
  return response.ok
 }))
 return resultsSent.filter(r=>r.status==='fulfilled'&&r.value).length
}
function queueAdminPush(ctx,env,kind,email){
 const task=sendAdminPush(env,kind,email).catch(()=>console.warn('No se pudo completar el envío de un aviso push.'))
 if(ctx?.waitUntil)ctx.waitUntil(task)
}
async function adminPushRoute(request,env,url,role,email){
 if(!['owner','manager','cashier'].includes(role))return fail('Acceso restringido.',403)
 if(request.method==='GET'&&url.pathname==='/api/admin-push/key')return json({publicKey:(await pushKeys(env,true)).public_key})
 if(request.method!=='POST'||request.headers.get('origin')!==url.origin||request.headers.get('content-type')!=='application/json')return fail('Acceso restringido.',403)
 const data=await request.json().catch(()=>null)
 if(!data||!validPushEndpoint(data.endpoint))return fail('Suscripción inválida.')
 if(url.pathname==='/api/admin-push/subscribe'){
  if(!validSubscription(data))return fail('Suscripción inválida.')
  const count=await env.DB.prepare('SELECT count(*) AS n FROM admin_push_devices WHERE email=? AND endpoint<>?').bind(email,data.endpoint).first()
  if(count.n>=12)return fail('Desactiva un dispositivo anterior antes de añadir otro.',409)
  const subscription={endpoint:data.endpoint,expirationTime:null,keys:{p256dh:data.keys.p256dh,auth:data.keys.auth}}
  await env.DB.prepare('INSERT INTO admin_push_devices VALUES(?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET email=excluded.email,subscription=excluded.subscription,updated=excluded.updated').bind(data.endpoint,email,JSON.stringify(subscription),Date.now()).run()
  return json({ok:true})
 }
 if(url.pathname==='/api/admin-push/unsubscribe'){
  await env.DB.prepare('DELETE FROM admin_push_devices WHERE endpoint=? AND email=?').bind(data.endpoint,email).run()
  return json({ok:true})
 }
 if(url.pathname==='/api/admin-push/test'){
  if(!await rateLimit(request,env,'push-test',email))return fail('Espera antes de enviar otra prueba.',429)
  const sent=await sendAdminPush(env,data.activation===true?'activation':'test',email,data.endpoint)
  return sent?json({sent}):fail('El servicio de avisos no aceptó la prueba. Verifica el permiso y vuelve a activar las notificaciones.',502)
 }
 return fail('No encontrado.',404)
}
