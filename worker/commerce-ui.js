let shopAccount=null, webOrderId=null, scanReader=null, scanRun=0
const codeOf=item=>'TE-'+item.id.replaceAll('-','').slice(0,12).toUpperCase()
const scannedKey=value=>{const code=String(value??'').trim().toUpperCase();return /^\d{8,14}$/.test(code)?code.replace(/^0+(?=\d)/,''):code}
const findCode=code=>{const value=scannedKey(code);return value?all.find(item=>codeOf(item)===value||scannedKey(item.barcode)===value):null}

function shelfCard(item){
 const reduction=item.promo?Math.round((1-item.promo/item.p)*100):0
 return '<article class="shelf-card">'+
  button('detail',item.id,'Ver '+item.n,'shelf-photo',photo(item)+(reduction>0?'<span class="shelf-discount">−'+reduction+'%</span>':''))+
  '<div class="shelf-copy">'+button('detail',item.id,item.n,'shelf-name')+
  '<div class="shelf-footer"><span>'+tilePrice(item)+'</span>'+button('add',item.id,'Añadir '+item.n+' a mi bolsa','shelf-add','+')+'</div></div></article>'
}
let shelfMarkup=''
function renderRails(list){
 const region=$('categoryRails')
 const show=!admin&&!cat&&!onlyFav&&!$('q').value.trim()&&$('sort').value==='rank'&&!['brand','size','budget'].some(id=>$(id).value)
 region.hidden=!show
 if(!show)return
 const groups=[['Calzado',x=>x.c==='Calzado','Calzado'],['Skincare',x=>x.c==='Belleza'&&/crema|serum|sérum|limpia|protector|mascarilla|hidrat|toner|tónico|mixsoon|facial|skin/i.test(x.n+' '+(x.brand||'')),'Belleza'],...['Infantil','Ropa','Bolsos','Accesorios','Tecnología'].map(c=>[c,x=>x.c===c,c])]
 if(list.some(x=>x.promo))groups.unshift(['Ofertas destacadas',x=>x.promo,null])
 const content=groups.map(([title,keep,target])=>{
  const products=list.filter(keep).slice(0,10)
  if(!products.length)return ''
  const paused=motionPreference.matches
  const playback=button('shelf-pause','',(paused?'Reanudar ':'Pausar ')+title,'shelf-arrow shelf-pause',paused?'▶':'Ⅱ')
  return '<section class="category-shelf"><div class="shelf-title"><h2>'+title+'</h2><div>'+(target?button('cat',categories.indexOf(target),'Ver categoría','text'):button('offers','','Ver ofertas','text'))+button('shelf-prev','','Anterior','shelf-arrow','‹')+button('shelf-next','','Siguiente','shelf-arrow','›')+playback+'</div></div><div class="shelf-track" tabindex="0" aria-label="'+title+'">'+products.map(shelfCard).join('')+'</div></section>'
 }).join('')
 if(content!==shelfMarkup){region.innerHTML=content;shelfMarkup=content}
}

async function showCustomerAccount(mode='login',after=null){
 if(mode==='login'){const data=await api('shop/account');shopAccount=data.customer
  if(shopAccount){
   modal('Mi cuenta','<p>'+esc(shopAccount.first_name+' '+shopAccount.last_name)+'</p><h3>Mis pedidos</h3>'+shopOrdersHTML(data.orders,false)+button('shop-logout','','Cerrar sesión','btn light'))
   return
  }
 }
 const register=mode==='register'
 modal(register?'Crear cuenta':'Iniciar sesión','<form class="stack" id="shopAuth">'+(register?'<label>Nombre<input name="first_name" autocomplete="given-name" required maxlength="70"></label><label>Apellido<input name="last_name" autocomplete="family-name" required maxlength="70"></label>':'')+'<label>Correo electrónico<input type="email" name="email" autocomplete="username" required maxlength="180"></label><label>Contraseña<input name="password" type="password" minlength="8" maxlength="128" autocomplete="'+(register?'new-password':'current-password')+'" required></label><button class="btn red">'+(register?'Registrarme':'Entrar')+'</button></form>'+button(register?'shop-account':'shop-register','',register?'Ya tengo cuenta':'Crear cuenta','text'))
 $('shopAuth').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget;e.submitter.disabled=true
  try{await api('shop/'+mode,Object.fromEntries(new FormData(form)));if(after)await after();else await showCustomerAccount()}
  catch(err){$('error').textContent=err.message;e.submitter.disabled=false}
 }
}

async function proofData(file){
 if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>15000000)throw Error('Selecciona una captura JPG, PNG o WebP.')
 const image=await createImageBitmap(file)
 try{
  const canvas=document.createElement('canvas'),ratio=Math.min(1,1600/Math.max(image.width,image.height))
  canvas.width=Math.max(1,Math.round(image.width*ratio));canvas.height=Math.max(1,Math.round(image.height*ratio))
  canvas.getContext('2d',{alpha:false}).drawImage(image,0,0,canvas.width,canvas.height)
  let result=canvas.toDataURL('image/jpeg',.8)
  if(result.length>940000)result=canvas.toDataURL('image/jpeg',.6)
  if(result.length>940000)throw Error('La captura es demasiado grande.')
  return result
 }finally{image.close()}
}

async function shopCheckout(){
 if(!entries().length)return showBag()
 const [{customer},config]=await Promise.all([api('shop/account'),api('shop/config')]);shopAccount=customer
 webOrderId??=crypto.randomUUID()
 modal('Finalizar pedido','<p><b>Total '+usd(total())+'</b> · Retiro en C.C. Lameda, local 10</p><form class="stack" id="webCheckout">'+(customer?'<p>'+esc(customer.first_name+' '+customer.last_name)+'</p>':'<label>Nombre y apellido<input name="name" autocomplete="name" required maxlength="141"></label><label>Correo<input name="email" type="email" required autocomplete="email" maxlength="180"></label>')+'<label>Cómo quieres pagar<select name="method"><option value="store">Pagar en tienda al retirar</option><option value="zelle">Zelle · adjuntar captura</option></select></label><div id="zelleProof" hidden><p>'+ (config.zelle?'Zelle de Tu Encarguito: <b>'+esc(config.zelle)+'</b>':'Si ya tienes los datos de Zelle de Tu Encarguito, puedes adjuntar tu captura. Para pedir los datos, contacta con la tienda antes de transferir.')+'</p><label>Captura del pago<input type="file" name="proof" accept="image/jpeg,image/png,image/webp"></label></div><button class="btn red">Enviar pedido</button></form>'+button('bag','','Volver a la bolsa','text'))
 const form=$('webCheckout'),method=form.elements.method,upload=form.elements.proof
 method.onchange=()=>{$('zelleProof').hidden=method.value!=='zelle';upload.required=method.value==='zelle'}
 form.onsubmit=async e=>{e.preventDefault();e.submitter.disabled=true
  try{
   const values=new FormData(form),method=values.get('method')
   const order=await api('shop/order',{id:webOrderId,name:values.get('name'),email:values.get('email'),method,total:Math.round(total()*100),lines:entries().map(({id,q})=>({id,q})),proof:method==='zelle'?await proofData(upload.files[0]):null})
   bag={};webOrderId=null;counter()
   modal('Pedido recibido','<p>Referencia <b>'+esc(order.id.slice(0,8).toUpperCase())+'</b></p><p>'+ (method==='zelle'?'Tu pago quedó pendiente de revisión.':'La tienda revisará el pedido. Paga cuando retires en el local.')+'</p>'+button('close','','Entendido','btn red'))
  }catch(err){$('error').textContent=err.message;e.submitter.disabled=false}
 }
}

let webOrders=[]
function shopOrdersHTML(orders,review){
 const labels={pending:'Pendiente de revisión',confirmed:'Confirmado',rejected:'Rechazado',cancelled:'Anulado'}
 return orders.length?orders.map(order=>'<article class="web-order"><div class="row between"><b>'+esc(order.id.slice(0,8).toUpperCase())+' · '+usd(order.total_cents/100)+'</b><span>'+esc(labels[order.status])+'</span></div><small>'+esc(fmtDate(order.created))+' · '+(order.method==='zelle'?'Zelle':'Pago en tienda')+'</small>'+(review?'<p>'+esc(order.name)+' · '+esc(order.email)+'</p>':'')+'<ul>'+JSON.parse(order.items).map(line=>'<li>'+line.q+' × '+esc(line.name)+'</li>').join('')+'</ul>'+(review&&order.has_proof?'<a href="/api/shop/proof?id='+encodeURIComponent(order.id)+'" target="_blank" rel="noopener">Ver captura privada</a>':'')+(review&&order.status==='pending'?'<div class="row">'+button('web-confirm',order.id,order.method==='zelle'?'Confirmar pago':'Registrar cobro','dashcta')+button('web-reject',order.id,'Rechazar','dashghost')+'</div>':'')+(review&&order.has_sale?'<div class="row">'+button('receipt',order.id,'Ver comprobante','dashghost')+'</div>':'')+'</article>').join(''):'<p>Aún no hay pedidos.</p>'
}
async function onlineOrders(){
 $('dashcontent').innerHTML='<section class="dsection">Cargando pedidos…</section>'
 try{
  const rows=await api('shop/review')
  if(section!=='web-orders')return
  webOrders=rows
  $('dashcontent').innerHTML='<section class="dsection"><div class="row">'+button('dashnav','store-settings','Configurar Zelle','dashghost')+'</div>'+shopOrdersHTML(rows,true)+'</section>'
 }
 catch(err){if(section==='web-orders')$('dashcontent').textContent=err.message}
}

function confirmOnlineOrder(id){
 const order=webOrders.find(order=>order.id===id)
 if(!order||order.status!=='pending')return
 const zelle=order.method==='zelle'
 const methods=['Efectivo USD','Efectivo Bs','Pago móvil','Zelle','Transferencia','Punto de venta']
 const select='<label>Método de pago<select name="paymentMethod" required><option value="">Selecciona cómo cobraste</option>'+methods.map(method=>'<option>'+esc(method)+'</option>').join('')+'</select></label>'
 modal('Confirmar cobro','<form id="webPayment" class="stack"><p>Total <b>'+usd(order.total_cents/100)+'</b></p><p>'+(zelle?'Confirma después de comprobar el abono por Zelle.':'Registra el cobro cuando hayas recibido el pago en tienda.')+'</p>'+(zelle?'':select)+'<div id="webPayRate" hidden><label>Tasa Bs. por USD usada en el cobro<input name="rate" type="number" min="0.000001" step="any" inputmode="decimal" disabled></label><small id="webRateStatus" aria-live="polite"></small></div><label>Referencia de pago (opcional)<input name="reference" maxlength="100"></label><button class="dashcta">Registrar venta y emitir comprobante</button></form>')
 const form=$('webPayment'),rate=form.elements.rate,method=form.elements.paymentMethod
 let rateRequest=0
 if(method)method.onchange=async()=>{
  const bolivars=['Efectivo Bs','Pago móvil','Punto de venta'].includes(method.value)
  const request=++rateRequest
  $('webPayRate').hidden=!bolivars
  rate.disabled=!bolivars
  rate.required=bolivars
  if(!bolivars||rate.value)return
  const status=$('webRateStatus')
  status.textContent='Consultando tasa BCV…'
  try{
   const quote=await api('bcv')
   if(request!==rateRequest||!form.isConnected)return
   if(!rate.value){rate.value=quote.rate;status.textContent='Tasa BCV del '+quote.date+'. Puedes ajustar la tasa al cobro recibido.'}
   else status.textContent=''
  }catch{
   if(request===rateRequest&&form.isConnected)status.textContent='Escribe la tasa usada para el cobro.'
  }
 }
 form.onsubmit=async event=>{
  event.preventDefault()
  const submit=event.submitter
  submit.disabled=true
  try{
   const result=await api('shop/review',{id,status:'confirmed',...Object.fromEntries(new FormData(form))})
   await load()
   await showReceipt(result.saleId)
  }catch(err){if($('error'))$('error').textContent=err.message;submit.disabled=false}
 }
}

function stopScan(){
 scanRun++;scanReader?.reset();scanReader=null
}
dlg.addEventListener('close',stopScan)
function scannerFields(){
 return '<div class="row scan-fields"><input id="scanValue" aria-label="Código de barras" placeholder="Escanea o escribe el código" autocomplete="off"><button type="button" id="scanApply" class="dashghost">Agregar</button><button type="button" id="scanCamera" class="dashghost">Usar cámara</button></div><div id="scanFrame" class="scan-frame" hidden><video id="scanVideo" playsinline muted></video><div class="scan-guide" aria-hidden="true"></div></div><small id="scanStatus" aria-live="polite"></small><div id="claimBarcode" hidden></div>'
}
let scannerLibrary
function bindScanner(accept,success='agregado.') {
 const input=$('scanValue'),status=$('scanStatus'),video=$('scanVideo'),frame=$('scanFrame'),camera=$('scanCamera')
 const claim=$('claimBarcode')
 const submit=value=>{
  const item=findCode(value)
  claim.hidden=true
  if(!item){
   const barcode=scannedKey(value)
   status.textContent='Código sin asignar.'
   if(!['owner','manager'].includes(role)||!/^[A-Z0-9._-]{3,64}$/.test(barcode))return
   stopScan();frame.hidden=true;camera.textContent='Usar cámara'
   claim.hidden=false
   claim.innerHTML='<div class="stack"><label>Buscar el producto y la talla del empaque<input id="claimSearch" type="search"></label><label>Producto<select id="claimItem"></select></label><button type="button" class="dashcta" id="claimSave">Vincular código '+esc(barcode)+'</button></div>'
   const draw=()=>{
    const terms=norm($('claimSearch').value.trim()).split(/\s+/)
    const matches=all.filter(x=>!x.barcode&&terms.every(term=>norm(x.n+' '+(x.brand||'')+' '+codeOf(x)).includes(term)))
    $('claimItem').innerHTML='<option value="">Selecciona el producto exacto</option>'+matches.slice(0,40).map(x=>'<option value="'+esc(x.id)+'">'+esc(x.n)+' · '+esc(x.c)+' · '+codeOf(x)+'</option>').join('')
   }
   $('claimSearch').oninput=draw
   $('claimSave').onclick=async e=>{
    const id=$('claimItem').value
    if(!id){status.textContent='Selecciona el producto exacto.';return}
    e.currentTarget.disabled=true
    try{await api('barcode',{id,barcode});await load();claim.hidden=true;status.textContent='Código guardado. Vuelve a escanear para agregar el producto.';input.value='';input.focus()}
    catch(err){status.textContent=err.message;$('claimSave').disabled=false}
   }
   draw();$('claimSearch').focus();return
  }
  const accepted=accept(item)
  if(status.isConnected){status.textContent=accepted?item.n+' '+success:'Revisa las existencias.';input.value='';input.focus()}
 }
 input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();submit(input.value)}}
 $('scanApply').onclick=()=>submit(input.value)
 camera.onclick=async()=>{
  if(scanReader){stopScan();frame.hidden=true;camera.textContent='Usar cámara';return}
  const run=++scanRun
  camera.disabled=true
  try{
   if(!window.ZXing){
    await (scannerLibrary??=new Promise((resolve,reject)=>{const script=document.createElement('script')
     script.src='/scanner.js?v=1'
     script.onload=resolve;script.onerror=reject;document.head.append(script)
    }).catch(error=>{scannerLibrary=null;throw error}))
   }
   if(run!==scanRun||!video.isConnected)return
   const reader=scanReader=new ZXing.BrowserMultiFormatReader()
   frame.hidden=false;camera.textContent='Apagar cámara'
   let previous='',at=0
   await reader.decodeFromConstraints({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}},video,result=>{
    if(run!==scanRun||!result)return
    const code=result.getText(),now=Date.now()
    if(code!==previous||now-at>2400){previous=code;at=now;submit(code)}
   })
   if(run!==scanRun||!video.isConnected)reader.reset()
  }catch{if(run===scanRun){stopScan();frame.hidden=true;camera.textContent='Usar cámara';status.textContent='Cámara no disponible. Escribe el código o conecta un lector de barras.'}}
  finally{camera.disabled=false}
 }
}

function scanPOS(){
 modal('Escanear para caja',scannerFields()+button('bag','','Ver caja','dashcta'))
 bindScanner(item=>change(item.id,1))
 $('scanValue').focus()
}
function scanInventory(){
 modal('Buscar producto por código',scannerFields())
 $('scanApply').textContent='Buscar'
 bindScanner(item=>{stopScan();stockEditor(item.id);return true},'encontrado.')
 $('scanValue').focus()
}
const code39={'0':52,'1':289,'2':97,'3':352,'4':49,'5':304,'6':112,'7':37,'8':292,'9':100,A:265,B:73,C:328,D:25,E:280,F:88,T:19,'-':133,'*':148}
function labelBars(code){
 let offset=10
 const bars=[]
 for(const char of '*'+code+'*'){
  const pattern=code39[char]
  for(let bit=8;bit>=0;bit--){const width=pattern&(1<<bit)?3:1;if(bit%2===0)bars.push('<rect x="'+offset+'" width="'+width+'" height="34"/>');offset+=width}
  offset++
 }
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+(offset+10)+' 34" role="img" aria-label="'+code+'">'+bars.join('')+'</svg>'
}
function printLabels(items){
 const popup=window.open('','_blank')
 if(!popup)return toast('Permite ventanas emergentes para imprimir.')
 popup.opener=null
 popup.document.write('<!doctype html><meta charset="utf-8"><title>Etiquetas Tu Encarguito</title><style>body{font:12px system-ui;display:grid;grid-template-columns:repeat(3,1fr);gap:8px}article{break-inside:avoid;border:1px solid #ddd;padding:8px;text-align:center}svg{display:block;width:100%;height:35px;margin:4px 0}b{display:block}</style>'+items.map(item=>'<article><b>'+esc(item.n)+'</b>'+labelBars(codeOf(item))+codeOf(item)+'</article>').join(''))
 popup.document.close();popup.focus();popup.print()
}


async function storeSettingsPage(){
 $('dashcontent').innerHTML='<section class="dsection">Cargando configuración…</section>'
 try{
  const {profile,zelle}=await api('shop/store-profile')
  if(section!=='store-settings')return
  const field=(key,label,value,attrs='')=>'<label>'+label+'<input name="'+key+'" value="'+esc(value)+'" '+attrs+'></label>'
  $('dashcontent').innerHTML='<section class="dsection"><form id="storeProfileForm" class="form-grid"><h2 class="full">Datos del negocio</h2>'+
   field('tradeName','Nombre comercial',profile.tradeName,'required maxlength="120"')+
   field('legalName','Razón social',profile.legalName,'maxlength="180"')+
   field('rif','RIF de la tienda',profile.rif,'maxlength="20" placeholder="J-12345678-9" autocapitalize="characters"')+
   field('phone','Teléfono',profile.phone,'type="tel" maxlength="36"')+
   field('email','Correo de contacto',profile.email,'type="email" maxlength="180"')+
   field('address','Dirección comercial',profile.address,'maxlength="250"')+
   '<p class="full">Estos datos aparecen en los nuevos comprobantes comerciales.</p><h2 class="full">Pago por Zelle</h2>'+
   field('zelle','Nombre y correo o teléfono de Zelle',zelle,'maxlength="180"')+
   '<p class="full">El cliente verá estos datos al elegir Zelle.</p><button class="dashcta full" type="submit">Guardar configuración</button><p id="profileStatus" class="full" role="status"></p></form></section>'
  $('storeProfileForm').onsubmit=async event=>{
   event.preventDefault()
   const submit=event.submitter,form=event.currentTarget,status=$('profileStatus')
   submit.disabled=true
   try{
    const saved=await api('shop/store-profile',Object.fromEntries(new FormData(form)))
    form.elements.rif.value=saved.profile.rif
    status.textContent='Configuración guardada.'
   }catch(error){status.textContent=error.message}
   finally{submit.disabled=false}
  }
 }catch(error){if(section==='store-settings')$('dashcontent').textContent=error.message}
}
