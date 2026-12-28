let pushDeviceActive=false,chatNoticeTimer
function showChatNotice(message){
 let notice=$('chatNotice')
 if(!notice){
  notice=document.createElement('aside')
  notice.id='chatNotice'
  notice.className='chat-notice'
  notice.innerHTML='<span role="status"></span><button type="button" data-action="dashnav" data-id="chat">Ver mensajes</button>'
  document.body.append(notice)
 }
 clearTimeout(chatNoticeTimer)
 notice.hidden=false
 notice.querySelector('span').textContent=message
 chatNoticeTimer=setTimeout(()=>{notice.hidden=true},6500)
}
function installAdminNotifications(side){
 if(!['owner','manager','cashier'].includes(role))return
 const area=document.createElement('section')
 area.className='push-controls'
 area.id='avisos'
 area.setAttribute('aria-label','Avisos del chat')
 area.innerHTML='<div class="push-title"><b>Notificaciones de este dispositivo</b><span id="chatPending" aria-live="polite"></span></div>'+
  '<div class="push-actions"><button type="button" id="pushOptIn">Activar notificaciones</button><button type="button" data-action="share-admin">Compartir o instalar Admin</button><button type="button" id="pushPreview">Probar en esta página</button>'+
  '<button type="button" id="pushTest" hidden>Enviar prueba al dispositivo</button><button type="button" id="pushOff" hidden>Desactivar avisos</button></div>'+
  '<small id="pushStatus" aria-live="polite"></small>'
 side.append(area)
 const opt=$('pushOptIn'),status=$('pushStatus'),test=$('pushTest'),off=$('pushOff')
 $('pushPreview').onclick=()=>showChatNotice('Prueba del chat: así verás un aviso en el administrador.')
 function refresh(active){
  pushDeviceActive=active
  opt.hidden=active;test.hidden=!active;off.hidden=!active
  status.textContent=active?'Notificaciones del dispositivo activas.':'Los mensajes nuevos aparecen aquí mientras el administrador esté abierto.'
 }
 const appleMobile=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
 const standalone=navigator.standalone===true||matchMedia('(display-mode: standalone)').matches
 if(appleMobile&&!standalone){
  const steps='En Safari toca Compartir → Agregar a pantalla de inicio. Abre Encarguito Admin, entra y toca Activar notificaciones.'
  status.textContent='Los avisos en pantalla ya están disponibles. Para recibirlos con la app cerrada, agrega el administrador a la pantalla de inicio.'
  opt.onclick=()=>modal('Activar los avisos en el iPhone','<p>'+steps+'</p>'+button('close','','Entendido','dashcta'))
  return
 }
 if(!('Notification' in window)||!('PushManager' in window)||!navigator.serviceWorker){
  status.textContent='Los avisos en pantalla ya están disponibles. Este navegador no admite avisos con el administrador cerrado.'
  opt.onclick=()=>showChatNotice('Puedes recibir avisos en pantalla mientras el administrador esté abierto.')
  return
 }
 let registration,publicKey,currentDevice
 opt.disabled=true
 status.textContent='Preparando avisos…'
 const ready=Promise.all([navigator.serviceWorker.register('/admin-sw.js').then(()=>navigator.serviceWorker.ready),api('admin-push/key')]).then(async ([worker,keys])=>{
  registration=worker
  publicKey=Uint8Array.from(atob(keys.publicKey.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
  currentDevice=await worker.pushManager.getSubscription()
  opt.disabled=false
  status.textContent='Activa los avisos para recibirlos también con el administrador cerrado.'
  if(currentDevice&&Notification.permission==='granted'&&!read('adminPushDisabled',false)){
   await api('admin-push/subscribe',currentDevice.toJSON())
   refresh(true)
  }
  return worker
 })
 ready.catch(()=>{status.textContent='No se pudieron preparar las notificaciones. Vuelve a cargar el administrador.'})
 opt.onclick=async()=>{
  if(!registration||!publicKey)return
  opt.disabled=true
  try{
   const subscription=currentDevice||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:publicKey})
   await api('admin-push/subscribe',subscription.toJSON())
   currentDevice=subscription
   save('adminPushDisabled',false)
   refresh(true)
   try{
    await api('admin-push/test',{endpoint:subscription.endpoint,activation:true})
    status.textContent='Se envió «Activaste las notificaciones de Tu Encarguito». Revisa el aviso del dispositivo.'
   }catch{status.textContent='Avisos registrados. Usa Enviar prueba para verificar la recepción.'}
  }catch(error){
   status.textContent=Notification.permission==='denied'?'Activa las notificaciones en los ajustes del dispositivo.':error.message||'No se pudieron activar los avisos.'
  }
  finally{opt.disabled=false}
 }
 test.onclick=async()=>{
  test.disabled=true
  try{
   const device=await (await ready).pushManager.getSubscription()
   if(!device){refresh(false);return}
   await api('admin-push/test',{endpoint:device.endpoint})
   status.textContent='Prueba enviada a este dispositivo.'
  }catch(error){status.textContent=error.message}
  finally{test.disabled=false}
 }
 off.onclick=async()=>{
  off.disabled=true
  try{
   const device=await (await ready).pushManager.getSubscription()
   if(device)await api('admin-push/unsubscribe',{endpoint:device.endpoint})
   save('adminPushDisabled',true)
   refresh(false)
  }catch(error){status.textContent=error.message}
  finally{off.disabled=false}
 }
}

window.addEventListener('hashchange',()=>{
 if(!admin||!$('sidebar'))return
 if(location.hash==='#avisos'&&owner){switchDash('store-settings');$('avisos')?.scrollIntoView({block:'start'})}
 if(location.hash==='#chat'&&role!=='cashier')switchDash('chat')
 if(location.hash==='#web-orders'&&role==='owner')switchDash('web-orders')
})
