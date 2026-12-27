let pushDeviceActive=false
function installAdminNotifications(side){
 if(!['owner','manager'].includes(role))return
 const area=document.createElement('section')
 area.className='push-controls'
 area.innerHTML='<button type="button" id="pushOptIn">Activar notificaciones</button><button type="button" id="pushTest" hidden>Enviar prueba</button><button type="button" id="pushOff" hidden>Desactivar avisos</button><small id="pushStatus" aria-live="polite"></small>'
 side.append(area)
 const opt=$('pushOptIn'),status=$('pushStatus'),test=$('pushTest'),off=$('pushOff')
 function refresh(active){
  pushDeviceActive=active
  opt.hidden=active;test.hidden=!active;off.hidden=!active
  status.textContent=active?'Avisos activos en este dispositivo.':''
 }
 const appleMobile=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
 const standalone=navigator.standalone===true||matchMedia('(display-mode: standalone)').matches
 if(appleMobile&&!standalone){
  opt.disabled=true
  status.textContent='En Safari toca Compartir → Agregar a pantalla de inicio. Abre el icono Encarguito Admin y activa los avisos.'
  return
 }
 if(!('Notification' in window)||!('PushManager' in window)||!navigator.serviceWorker){
  opt.disabled=true
  status.textContent='Este navegador no admite avisos con la página cerrada.'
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
  status.textContent=''
  if(currentDevice&&Notification.permission==='granted'){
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
   refresh(true)
   try{
    await api('admin-push/test',{endpoint:subscription.endpoint})
    status.textContent='Notificación de activación enviada.'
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
   if(device){await api('admin-push/unsubscribe',{endpoint:device.endpoint});await device.unsubscribe()}
   currentDevice=null
   refresh(false)
  }catch(error){status.textContent=error.message}
  finally{off.disabled=false}
 }
}

window.addEventListener('hashchange',()=>{
 if(!admin||!$('sidebar'))return
 if(location.hash==='#chat'&&role!=='cashier')switchDash('chat')
 if(location.hash==='#web-orders'&&role==='owner')switchDash('web-orders')
})
