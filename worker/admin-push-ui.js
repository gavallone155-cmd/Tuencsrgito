let pushDeviceActive=false
function installAdminNotifications(side){
 if(!['owner','manager','cashier'].includes(role))return
 const area=document.createElement('section')
 area.className='push-controls'
 area.innerHTML='<button type="button" id="pushOptIn">Activar notificaciones</button><button type="button" id="pushTest" hidden>Enviar prueba</button><button type="button" id="pushOff" hidden>Desactivar avisos</button><button type="button" data-action="share-admin">Compartir e instalar</button><small id="pushStatus" aria-live="polite"></small>'
 side.append(area)
 const opt=$('pushOptIn'),status=$('pushStatus'),test=$('pushTest'),off=$('pushOff')
 function refresh(active){
  pushDeviceActive=active
  opt.hidden=active;test.hidden=!active;off.hidden=!active
  status.textContent=active?'Avisos activos en este dispositivo.':''
 }
 if(!('Notification' in window)||!('PushManager' in window)||!navigator.serviceWorker){
  opt.disabled=true
  status.textContent=/iPhone|iPad/.test(navigator.userAgent)?'En Safari, agrega Administración a la pantalla de inicio y ábrela desde su icono.':'Este navegador no admite avisos con la página cerrada.'
  return
 }
 const ready=navigator.serviceWorker.register('/admin-sw.js').then(()=>navigator.serviceWorker.ready)
 ready.then(async registration=>{
  const current=await registration.pushManager.getSubscription()
  if(current&&Notification.permission==='granted'&&!read('pushAdminDisabled',false)){
   await api('admin-push/subscribe',current.toJSON())
   refresh(true)
  }
 }).catch(()=>{status.textContent='No se pudieron preparar las notificaciones.'})
 opt.onclick=async()=>{
  opt.disabled=true
  try{
   if(await Notification.requestPermission()!=='granted'){
    status.textContent='Permite las notificaciones de Tu Encarguito en los ajustes del dispositivo.'
    return
   }
   const [registration,keys]=await Promise.all([ready,api('admin-push/key')])
   const publicKey=Uint8Array.from(atob(keys.publicKey.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
   const subscription=(await registration.pushManager.getSubscription())||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:publicKey})
   await api('admin-push/subscribe',subscription.toJSON())
   save('pushAdminDisabled',false)
   refresh(true)
  }catch(error){status.textContent=error.message||'No se pudieron activar los avisos.'}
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
   save('pushAdminDisabled',true)
   refresh(false)
  }catch(error){status.textContent=error.message}
  finally{off.disabled=false}
 }
}

window.addEventListener('hashchange',()=>{
 if(!admin||!$('sidebar'))return
 if(location.hash==='#tasks')switchDash('tasks')
 if(location.hash==='#chat'&&role!=='cashier')switchDash('chat')
 if(location.hash==='#web-orders'&&role==='owner')switchDash('web-orders')
})
