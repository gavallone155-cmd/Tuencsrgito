function shareAdminApp(){
 const url=location.origin+'/admin'
 modal('Encarguito Admin','<p>En Safari, abre Administración y toca <b>Compartir → Agregar a pantalla de inicio</b>. Abre el icono <b>Encarguito Admin</b> y pulsa <b>Activar notificaciones</b>.</p><button id="shareAdminApp" type="button" class="dashcta">Compartir acceso al administrador</button><p id="shareHint" role="status"></p>')
 $('shareAdminApp').onclick=async()=>{try{
  if(navigator.share)await navigator.share({title:'Encarguito Admin',url})
  else{await navigator.clipboard.writeText(url);$('shareHint').textContent='Enlace copiado.'}
 }catch(e){if(e.name!=='AbortError')$('shareHint').textContent=url}}
}
function customerOffers(){
 const old=read('customerOfferSubscription',null)
 modal('Avisos de ofertas','<p>Recibe promociones de Tu Encarguito en este dispositivo.</p><button id="customerOfferButton" class="dashcta">'+(old?'Desactivar ofertas':'Activar notificaciones')+'</button><p id="offerDeviceStatus" role="status"></p>')
 const button=$('customerOfferButton'),status=$('offerDeviceStatus')
 if(!old&&(!('Notification' in window)||!('PushManager' in window)||!navigator.serviceWorker)){
  button.disabled=true;status.textContent='En iPhone, agrega la tienda a la pantalla de inicio desde Safari. Abre el icono y activa los avisos.'
  return
 }
 button.onclick=async()=>{
  button.disabled=true
  try{
   if(old){await api('operations/offer-unsubscribe',old);save('customerOfferSubscription',null);return customerOffers()}
   if(await Notification.requestPermission()!=='granted'){status.textContent='Permite las notificaciones en los ajustes del dispositivo.';return}
   await navigator.serviceWorker.register('/admin-sw.js')
   const reg=await navigator.serviceWorker.ready,keys=await api('operations/offers-key')
   const key=Uint8Array.from(atob(keys.publicKey.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
   const device=(await reg.pushManager.getSubscription())||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key})
   const optOut=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('')
   await api('operations/offer-subscribe',{...device.toJSON(),optOut})
   save('customerOfferSubscription',{endpoint:device.endpoint,optOut})
   customerOffers()
   $('offerDeviceStatus').textContent='Ofertas activadas.'
  }catch(e){status.textContent=e.message}
  finally{button.disabled=false}
 }
}
function bindOperationsForm(id,action){
 const form=$(id)
 if(!form)return
 form.onsubmit=async e=>{
  e.preventDefault()
  const submit=e.submitter,status=form.querySelector('[role=status]')
  submit.disabled=true
  try{await action(Object.fromEntries(new FormData(form)),form,status)}
  catch(error){if(status)status.textContent=error.message}
  finally{submit.disabled=false}
 }
}
async function tasksPage(){
 const {tasks,team,viewer}=await api('operations/tasks')
 if(section!=='tasks')return
 $('dashcontent').innerHTML='<section class="dsection">'+(owner?'<form id="taskForm" class="form-grid"><label>Empleado<select name="assignee" required><option value="">Seleccionar</option>'+team.map(x=>'<option>'+esc(x)+'</option>').join('')+'</select></label><label>Fecha límite<input type="date" name="due"></label><label class="full">Tarea<input name="title" maxlength="160" required></label><button class="dashcta full">Asignar tarea</button><p role="status" class="full"></p></form>':'')+'<h2>'+ (owner?'Tareas del equipo':'Mis tareas')+'</h2>'+ (tasks.length?tasks.map(t=>'<article class="web-order"><b>'+esc(t.title)+'</b><p>'+esc(t.assignee)+(t.due?' · '+esc(t.due):'')+(t.complete?' · Completada':' · Pendiente')+'</p>'+(!t.complete&&t.assignee===viewer?button('task-done',t.id,'Marcar como hecha','dashghost'):'')+'</article>').join(''):'<p>No hay tareas.</p>')+'</section>'
 const id=crypto.randomUUID()
 bindOperationsForm('taskForm',async a=>{await api('operations/tasks',{...a,id});await tasksPage()})
}
async function operationsOffersPage(){
 const {count}=await api('operations/offers')
 if(section!=='offers')return
 $('dashcontent').innerHTML='<section class="dsection"><h2>Enviar oferta por notificación</h2><p>Dispositivos suscritos: '+esc(count)+'</p><form id="offerSendForm" class="form-grid"><label class="full">Título<input name="title" maxlength="60" required></label><label class="full">Mensaje<textarea name="body" maxlength="150" required></textarea></label><button class="dashcta full" '+(count?'':'disabled')+'>Enviar notificación</button><p class="full" role="status"></p></form></section>'
 bindOperationsForm('offerSendForm',async (a,form,status)=>{
  if(!confirm('¿Enviar esta oferta a los clientes que activaron avisos?'))return
  const campaign=crypto.randomUUID()
  let after='',sent=0,attempted=0
  do{
   const batch=await api('operations/offers',{...a,campaign,after})
   sent+=batch.sent;attempted+=batch.attempted;after=batch.next
   status.textContent='Aceptados por el servicio: '+sent+' de '+attempted+'.'
  }while(after)
  status.textContent='Envío completado: '+sent+' de '+attempted+' avisos aceptados.'
 })
}
async function promotionsPage(){
 const {promotions}=await api('operations/promotions')
 if(section!=='coupons')return
 $('dashcontent').innerHTML='<section class="dsection"><h2>Códigos de promoción</h2><form id="promoForm" class="form-grid"><label>Código<input name="code" placeholder="PRIMERENVIO" required maxlength="24" autocapitalize="characters"></label><label>Tipo<select name="kind"><option value="shipping">Envío gratis</option><option value="percent">Porcentaje de descuento</option><option value="fixed">Monto fijo en USD</option></select></label><label id="promoAmount" hidden>Descuento<input name="amount" type="number" value="0" min="0" step=".01"></label><label><input name="first" type="checkbox"> Solo primera compra o primer envío, según el tipo</label><label><input name="active" type="checkbox" checked> Activo</label><button class="dashcta full">Guardar código</button><p class="full" role="status"></p></form>'+promotions.map(p=>'<article class="web-order"><b>'+esc(p.code)+'</b> · '+(p.kind==='shipping'?'Envío gratis':p.kind==='percent'?p.amount+'%':usd(p.amount/100))+(p.first_only?' · Primera vez':'')+(p.active?' · Activo':' · Inactivo')+button('promo-edit',p.code,'Editar','dashghost')+'</article>').join('')+'</section>'
 const form=$('promoForm')
 form.elements.kind.onchange=()=>{$('promoAmount').hidden=form.elements.kind.value==='shipping'}
 $('dashcontent').querySelectorAll('[data-action=promo-edit]').forEach(b=>b.onclick=()=>{
  const p=promotions.find(x=>x.code===b.dataset.id)
  form.elements.code.value=p.code;form.elements.kind.value=p.kind;form.elements.first.checked=!!p.first_only
  form.elements.active.checked=!!p.active;form.elements.amount.value=p.kind==='fixed'?p.amount/100:p.amount;form.elements.kind.onchange();form.scrollIntoView()
 })
 bindOperationsForm('promoForm',async a=>{await api('operations/promotions',{code:a.code,kind:a.kind,amount:a.kind==='fixed'?Math.round(+a.amount*100):+a.amount,first:a.first==='on',active:a.active==='on'});await promotionsPage();toast('Código guardado')})
}
async function walletPage(query=''){
 const customers=await api('operations/wallet?q='+encodeURIComponent(query))
 if(section!=='wallet')return
 $('dashcontent').innerHTML='<section class="dsection"><h2>Billeteras de clientes</h2><form id="walletSearch" class="row"><label>Cliente<input name="q" value="'+esc(query)+'" placeholder="Nombre o correo"></label><button class="dashghost">Buscar</button><p role="status"></p></form>'+customers.map(c=>'<article class="web-order"><b>'+esc(c.first_name+' '+c.last_name)+'</b><p>'+esc(c.email)+' · Saldo '+usd(c.balance/100)+'</p><small>'+c.points+' puntos · '+usd(c.earned/100)+' ganados en recompensas</small><br>'+button('wallet-add',c.email,'Abonar saldo','dashcta')+'</article>').join('')+(!customers.length?'<p>No hay clientes registrados que coincidan.</p>':'')+'</section>'
 bindOperationsForm('walletSearch',a=>walletPage(a.q))
}
function walletAdd(email){
 const id=crypto.randomUUID()
 modal('Abonar billetera','<p>'+esc(email)+'</p><form id="walletCreditForm" class="form-grid"><label>Monto USD<input type="number" name="usd" min=".01" max="100000" step=".01" required></label><label>Motivo<input name="note" maxlength="140" required></label><button class="dashcta full">Abonar saldo</button><p role="status" class="full"></p></form>')
 bindOperationsForm('walletCreditForm',async a=>{await api('operations/wallet',{email,id,cents:Math.round(+a.usd*100),note:a.note});dlg.close();await walletPage(email);toast('Saldo abonado')})
}
function staffPassword(){
 modal('Crear acceso de empleado','<form id="staffAccessForm" class="form-grid"><label>Correo<input type="email" name="email" required autocomplete="off"></label><label>Rol<select name="role"><option value="cashier">Cajero</option><option value="manager">Encargado</option></select></label><label class="full">Clave temporal<input type="password" name="password" minlength="12" maxlength="128" autocomplete="new-password" required></label><label class="full"><input type="checkbox" id="showTempPassword"> Mostrar clave temporal</label><p class="full">Comparte el correo y la clave temporal en privado. El empleado elegirá su contraseña al entrar.</p><button class="dashcta full">Crear acceso</button><p role="status" class="full"></p></form>')
 $('showTempPassword').onchange=e=>{$('staffAccessForm').elements.password.type=e.target.checked?'text':'password'}
 bindOperationsForm('staffAccessForm',async a=>{await api('operations/staff-password',a);dlg.close();await inlineTeam();toast('Acceso creado')})
}

async function loyaltyPage(){
 const r=await api('operations/loyalty')
 if(section!=='loyalty')return
 $('dashcontent').innerHTML='<section class="dsection"><form class="form-grid" id="loyaltyForm">'+
 '<label class="full">Programa de puntos<select name="enabled"><option value="1">Activo</option><option value="0">En pausa</option></select></label>'+
 '<label>Puntos por cada US$1<input type="number" name="per_usd" inputmode="numeric" required min="1" max="100"></label>'+
 '<label>Puntos para canjear<input type="number" name="goal" inputmode="numeric" required min="1" max="100000"></label>'+
 '<label class="full">Abono a la billetera en USD<input name="reward" required inputmode="decimal" maxlength="7"></label>'+
 '<div class="full loyalty-card"><b>Así lo verá el cliente</b><span id="rewardPreview" aria-live="polite"></span></div>'+
 '<small class="full">Los cambios se aplican a partir del próximo cobro confirmado. Los puntos y abonos existentes se conservan. El delivery y los pagos con saldo no acumulan puntos. Las anulaciones revierten las recompensas que correspondan.</small>'+
 '<button class="dashcta full" type="submit">Guardar cambios</button><p role="status" class="full"></p></form></section>'
 const form=$('loyaltyForm'),f=form.elements
 f.enabled.value=String(r.enabled);f.per_usd.value=r.per_usd;f.goal.value=r.goal;f.reward.value=(r.reward/100).toFixed(2)
 function readPolicy(){
  const amount=f.reward.value.trim().replace(',','.')
  return {enabled:f.enabled.value==='1',per_usd:Number(f.per_usd.value),goal:Number(f.goal.value),reward:/^\d+(\.\d{1,2})?$/.test(amount)?Math.round(Number(amount)*100):0,revision:r.revision}
 }
 form.oninput=()=>{
  form.querySelector('[role=status]').textContent=''
  const p=readPolicy()
  f.reward.setCustomValidity(!p.reward||p.reward>100000?'Indica entre 0,01 y 1000 USD.':p.reward*p.per_usd>100*p.goal?'La recompensa supera el valor de la compra.':'')
  $('rewardPreview').textContent=form.matches(':valid')?rewardTerms(p):'Revisa los valores para ver el ejemplo.'
 }
 form.oninput()
 bindOperationsForm('loyaltyForm',async(_,current,status)=>{
  const p=readPolicy()
  if(!confirm(rewardTerms(p)+' ¿Guardar estas reglas?'))return
  const saved=await api('operations/loyalty',p)
  r.revision=saved.revision
  status.textContent='Reglas de fidelidad guardadas.'
 })
}
