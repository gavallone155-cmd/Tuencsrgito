let ratings=new Map(),ratingSeq=0
async function loadRatings(){
 const seq=++ratingSeq
 try{
  const rows=await api('shop/ratings')
  if(seq!==ratingSeq||!Array.isArray(rows))return
  ratings=new Map(rows.map(r=>[r.product,r]))
  if(!admin)render()
 }catch{if($('sort').value==='rated')toast('No se pudieron cargar las valoraciones.')}
}
function scoreBadge(id){
 const r=ratings.get(id)
 return r?'<span class="scoreBadge"><span aria-hidden="true">★</span> '+r.score.toFixed(1)+' / 5 · '+r.votes+(r.votes===1?' voto':' votos')+'</span>':''
}
function rankReviews(a,b){
 const x=ratings.get(a.id),y=ratings.get(b.id)
 return y.score-x.score||y.votes-x.votes
}
async function viewReviews(id){
 const product=map[id]
 modal('Reseñas','<strong>'+esc(product?.n||'Producto')+'</strong><div id="reviewBody" class="stack">Cargando…</div>'+(product?button('detail',id,'Ver producto','btn light'):''))
 const box=$('reviewBody')
 const fetchPage=offset=>api('shop/reviews?product='+encodeURIComponent(id)+'&offset='+offset)
 try{
  const data=await fetchPage(0)
  if(!box.isConnected)return
  const mine=data.mine
  box.innerHTML=scoreBadge(id)+(data.eligible?`<form id="reviewForm" class="stack">
   <b>${mine?'Editar mi reseña':'Califica tu compra'}</b>
   <div class="starPick">${[1,2,3,4,5].map(n=>'<label><input type="radio" name="stars" required value="'+n+'" aria-label="'+n+' de 5" '+(mine?.stars===n?'checked':'')+'><span>★</span></label>').join('')}</div>
   <textarea rows="3" maxlength="500" aria-label="Comentario opcional" placeholder="¿Qué te pareció? (opcional)">${esc(mine?.comment||'')}</textarea>
   <small>Tu reseña será pública. Evita incluir datos personales. No mostramos tu nombre ni correo.</small>
   <button type="submit" class="btn">${mine?'Guardar cambios':'Publicar reseña'}</button>
   ${mine?'<button type="button" id="deleteReview" class="text">Eliminar mi reseña</button>':''}</form>`:data.signedIn?'<small>Solo puedes calificar productos de compras confirmadas vinculadas a tu cuenta.</small>':'<button class="btn" id="reviewLogin">Inicia sesión para calificar</button>')+'<div id="reviewList"></div><button class="text" id="moreReviews">Más reseñas</button>'
  if($('reviewLogin'))$('reviewLogin').onclick=()=>showCustomerAccount()
  const list=$('reviewList'),more=$('moreReviews')
  let count=0
  function append(page){
   count+=page.list.length
   list.insertAdjacentHTML('beforeend',page.list.map(r=>'<article class="buyerReview"><b aria-label="'+r.stars+' de 5">'+'★'.repeat(r.stars)+'☆'.repeat(5-r.stars)+'</b><small>Compra verificada · '+esc(r.updated.slice(0,10))+'</small><p>'+esc(r.comment)+'</p></article>').join('')||'<p>Todavía no hay reseñas.</p>')
   more.hidden=!page.more
  }
  append(data)
  more.onclick=async()=>{more.disabled=true;try{append(await fetchPage(count))}catch{more.textContent='Reintentar'}finally{more.disabled=false}}
  const form=$('reviewForm')
  if(!form)return
  const paint=()=>form.querySelectorAll('input').forEach(i=>i.parentElement.classList.toggle('lit',+i.value<=+form.elements.stars.value))
  paint();form.onchange=paint
  async function saveReview(remove){
   form.querySelectorAll('button').forEach(b=>b.disabled=true)
   try{
    await api('shop/product-review',{product:id,stars:+form.elements.stars.value,comment:form.querySelector('textarea').value,remove})
    await loadRatings()
    if(box.isConnected&&dlg.open)await viewReviews(id)
   }catch(err){if(box.isConnected)$('error').textContent=err.message}
   finally{form.querySelectorAll('button').forEach(b=>b.disabled=false)}
  }
  form.onsubmit=e=>{e.preventDefault();saveReview(false)}
  if(mine)$('deleteReview').onclick=()=>{if(confirm('¿Eliminar tu reseña?'))saveReview(true)}
 }catch{box.textContent='No pudimos cargar las reseñas. Intenta de nuevo.'}
}
let shopAccount=null, webOrderId=null, scanReader=null, scanRun=0
const codeOf=item=>'TE-'+item.id.replaceAll('-','').slice(0,12).toUpperCase()
const scannedKey=value=>{const code=String(value??'').trim().toUpperCase();return /^\d{8,14}$/.test(code)?code.replace(/^0+(?=\d)/,''):code}
const findCode=code=>{const value=scannedKey(code);return value?all.find(item=>codeOf(item)===value||scannedKey(item.barcode)===value):null}

// Each frame uses the matching shop photograph. New uploads bypass the frame.
const studioFrames={
 '7620e558-aaee-5e0a-8ef2-ccef43f5ad45':[8,3,'2 24 276 290',
 'M15 219 Q16 206 40 193 L68 178 Q69 172 80 168 L99 159 L107 157 L113 151 L124 149 L127 140 L138 138 Q142 121 154 124 L168 128 Q200 133 222 114 Q224 96 229 95 Q235 92 239 101 L248 119 L258 158 L261 174 L265 188 L263 195 L236 205 L207 215 L172 225 L140 237 L105 246 Q78 247 59 243 Q19 246 16 231Z'],
 'a7fd5701-7569-54e7-ad1e-6f1ff7dabac9':[299,3,'285 47 294 309',
 'M299 136 L325 121 Q342 106 369 95 L375 87 L373 69 Q390 52 391 75 Q402 72 403 82 Q403 89 390 106 Q386 129 434 132 L454 116 Q464 111 466 120 L474 153 L483 169 L501 146 L506 146 L486 177 L498 217 L505 230 L507 251 Q514 274 546 293 Q559 302 560 320 L553 332 Q545 342 518 333 L484 320 L457 300 L412 264 L397 246 L381 233 L346 204 L319 186 L305 170 L299 161Z'],
 '8f3ebbd6-fa2c-5ec7-a9cb-43c906872b4c':[590,3,'584 23 282 315',
 'M637 204 L646 165 L650 123 L671 99 L686 94 L687 81 L696 81 L698 94 L709 99 L718 130 L715 177 L720 227 L719 264 Q715 315 666 312 Q616 314 620 261Z M723 217 L728 169 L729 131 L740 106 L752 100 L754 91 L763 91 L764 99 L776 102 L795 128 L802 179 L819 247 Q845 331 777 327 Q723 329 727 270Z'],
 '492d0ccb-47ea-5c01-9411-19ee5d99b57c':[299,374,'285 405 295 321',
 'M310 581 L320 505 Q327 473 347 468 L379 451 L383 420 L429 428 L461 426 L470 439 L467 452 L500 465 Q521 484 552 585 Q548 594 518 593 L500 558 L497 618 L492 618 L485 701 L469 702 L429 623 L391 698 Q375 723 365 715 L366 696 L360 680 L357 586 L347 541 L337 547 L328 593 Q313 597 310 581Z'],
 '09df3753-0a7c-5623-b962-46cca5a46116':[590,374,'575 387 308 338',
 'M636 485 L648 449 L666 438 L671 448 L672 427 Q677 409 698 412 L699 401 L721 404 L729 410 Q747 400 754 419 L796 430 L820 435 L803 466 L814 474 L798 503 L796 526 L804 533 L792 549 L796 652 L782 668 L772 710 L715 707 L706 684 L682 667 L682 646 L670 603 L657 540 L636 529 L643 511Z']
}

function productArtwork(x,context="grid"){
 if(!admin&&statuses['Sin foto'](x))return '<span class="requestPhoto">'+ico('chat')+'Pedir foto</span>'
 const frame=studioFrames[x.id]
 if(!frame||x.img!=='/foto/'+x.id)return context==="hero"?photo(x,'heroStill',true):photo(x,'catalogPhoto')
 const [left,top,view,path]=frame,clipId='itemFrame-'+context+'-'+x.id
 return '<svg class="studioFrame" viewBox="'+view+'" role="img" aria-label="'+esc(x.n)+'"><defs><clipPath id="'+clipId+'"><path d="'+path+'"/></clipPath></defs><image x="'+left+'" y="'+top+'" width="274" height="365" preserveAspectRatio="none" href="'+esc(originalPhoto(x.img+(x.id.startsWith('8f3ebbd6-')?'-2':'')))+'" clip-path="url(#'+clipId+')"/></svg>'
}

function shelfCard(item,group){
 const reduction=item.promo?Math.round((1-item.promo/item.p)*100):0
 return '<article class="shelf-card">'+
  button('detail',item.id,'Ver '+item.n,'shelf-photo',productArtwork(item,"shelf"+group)+(reduction>0?'<span class="shelf-discount">−'+reduction+'%</span>':''))+
  '<div class="shelf-copy">'+button('detail',item.id,item.n,'shelf-name')+scoreBadge(item.id)+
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
 if(list.some(x=>ratings.has(x.id)))groups.unshift(['Mejor valorados',x=>ratings.has(x.id),'rated'])
 const content=groups.map(([title,keep,target],group)=>{
  const pool=list.filter(keep);if(target==='rated')pool.sort(rankReviews)
  const products=pool.slice(0,10)
  if(!products.length)return ''
  const paused=motionPreference.matches
  const playback=button('shelf-pause','',(paused?'Reanudar ':'Pausar ')+title,'shelf-arrow shelf-pause',paused?'▶':'Ⅱ')
  return '<section class="category-shelf"><div class="shelf-title"><h2>'+title+'</h2><div>'+(target==='rated'?button('rated-list','','Ver todos','text'):target?button('cat',categories.indexOf(target),'Ver categoría','text'):button('offers','','Ver ofertas','text'))+button('shelf-prev','','Anterior','shelf-arrow','‹')+button('shelf-next','','Siguiente','shelf-arrow','›')+playback+'</div></div><div class="shelf-track" tabindex="0" aria-label="'+title+'">'+products.map(item=>shelfCard(item,group)).join('')+'</div></section>'
 }).join('')
 if(content!==shelfMarkup){region.innerHTML=content;shelfMarkup=content}
}

function rewardTerms(r){
 if(!r?.enabled)return 'La acumulación de puntos está en pausa. Conservas tus puntos y el saldo de tu billetera.'
 return 'Por cada US$1 en productos acumulas '+r.per_usd+(r.per_usd===1?' punto.':' puntos.')+' Cada '+r.goal+(r.goal===1?' punto':' puntos')+' recibes '+usd(r.reward/100)+' en tu billetera.'
}
async function showCustomerAccount(mode='login',after=null){
 if(mode==='login'){const data=await api('shop/account');shopAccount=data.customer
  if(shopAccount){
   if(after)return after()
   return openCustomerHub()
  }
 }
 const register=mode==='register'
 const switchAccount=after?(register?'checkout-login':'checkout-register'):(register?'shop-account':'shop-register')
 const explanation=after?'<p>Paso 1 de 2 · Identifícate para continuar al pago. Tu bolsa está guardada.</p>':''
 modal(register?'Crear cuenta':'Iniciar sesión',explanation+'<form class="stack" id="shopAuth">'+(register?'<label>Nombre<input name="first_name" autocomplete="given-name" required maxlength="70"></label><label>Apellido<input name="last_name" autocomplete="family-name" required maxlength="70"></label>':'')+'<label>Correo electrónico<input type="email" name="email" autocomplete="username" required maxlength="180"></label><label>Contraseña<input name="password" type="password" minlength="8" maxlength="128" autocomplete="'+(register?'new-password':'current-password')+'" required></label><button class="btn red">'+(after?(register?'Registrarme y continuar':'Entrar y continuar'):(register?'Registrarme':'Entrar'))+'</button></form>'+button(switchAccount,'',register?'Ya tengo cuenta':'Crear cuenta','text')+(after?button('bag','','Volver a la bolsa','text'):''))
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

function shopPin(p){
 return p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=85&&Math.abs(p.lng)<=180?{lat:p.lat,lng:p.lng}:null
}
function deliveryPrice(origin,dest){
 if(!origin||!dest)return null
 const r=Math.PI/180, a=Math.sin((dest.lat-origin.lat)*r/2)**2+Math.cos(origin.lat*r)*Math.cos(dest.lat*r)*Math.sin((dest.lng-origin.lng)*r/2)**2
 const km=12742*Math.asin(Math.sqrt(Math.min(1,a)))
 return {km:+km.toFixed(2),fee:Math.max(150,Math.round(55*km))}
}
function pinMap(host,initial,origin,update){
 let center=initial||origin||{lat:9.32,lng:-70.61},zoom=initial||origin?16:13,selected=initial
 host.innerHTML='<button class="btn light" type="button" data-gps>Usar mi ubicación actual</button><small>También puedes tocar el mapa para fijar el punto. Usa + para acercarte.</small><div class="pinMap"><div class="pinTiles"></div><div class="pinZoom"><button type="button" aria-label="Acercar">+</button><button type="button" aria-label="Alejar">−</button></div><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a></div><small role="status" class="pinStatus"></small>'
 const tiles=host.querySelector('.pinTiles'),status=host.querySelector('.pinStatus'),gps=host.querySelector('[data-gps]')
 const scale=()=>256*2**zoom
 const project=p=>[(p.lng+180)/360*scale(),(1-Math.asinh(Math.tan(p.lat*Math.PI/180))/Math.PI)/2*scale()]
 function draw(){
  const [cx,cy]=project(center),w=tiles.clientWidth,h=tiles.clientHeight
  if(!w)return
  let html=''
  for(let x=Math.floor((cx-w/2)/256);x<=(cx+w/2)/256;x++)for(let y=Math.floor((cy-h/2)/256);y<=(cy+h/2)/256;y++){
   html+='<img alt="" referrerpolicy="origin" draggable="false" style="left:'+Math.round(x*256-cx+w/2)+'px;top:'+Math.round(y*256-cy+h/2)+'px" src="https://tile.openstreetmap.org/'+zoom+'/'+x+'/'+y+'.png">'
  }
  tiles.innerHTML=html+(selected?'<b aria-label="Ubicación seleccionada"></b>':'')
  for(const im of tiles.querySelectorAll('img'))im.onerror=()=>{status.textContent='Mapa sin conexión. Puedes usar el GPS y escribir la dirección.'}
 }
 function setPoint(lat,lng){
  if(!host.isConnected)return
  center=selected={lat:+lat.toFixed(6),lng:+lng.toFixed(6)}
  status.textContent='Punto marcado · '+selected.lat+', '+selected.lng
  draw();update(selected)
 }
 tiles.onclick=e=>{
  const b=tiles.getBoundingClientRect(),[x,y]=project(center)
  setPoint(Math.atan(Math.sinh(Math.PI*(1-2*(y+e.clientY-b.top-b.height/2)/scale())))*180/Math.PI,(x+e.clientX-b.left-b.width/2)/scale()*360-180)
 }
 host.querySelectorAll('.pinZoom button').forEach((b,i)=>b.onclick=()=>{zoom=Math.min(19,Math.max(10,zoom+(i?-1:1)));draw()})
 gps.onclick=()=>{
  if(!navigator.geolocation){status.textContent='Marca el punto en el mapa.';return}
  gps.disabled=true;status.textContent='Buscando tu ubicación…'
  navigator.geolocation.getCurrentPosition(p=>{gps.disabled=false;zoom=17;setPoint(p.coords.latitude,p.coords.longitude)},()=>{gps.disabled=false;status.textContent='No pudimos acceder al GPS. Toca el mapa para marcar el punto.'},{enableHighAccuracy:true,timeout:12000,maximumAge:0})
 }
 if(initial)status.textContent='Punto guardado · '+initial.lat+', '+initial.lng
 requestAnimationFrame(draw)
 const observer=new ResizeObserver(()=>{if(!host.isConnected)observer.disconnect();else draw()})
 observer.observe(tiles)
}
const bsAmount=cents=>'Bs. '+(cents/100).toLocaleString('es-VE',{minimumFractionDigits:2,maximumFractionDigits:2})
function bsSummary(cents,q){
 const label=q.mode==='EUR'?'Euro BCV':q.mode==='manual'?'Tasa de la tienda':'Dólar BCV'
 return '<b>'+bsAmount(Math.round(cents*q.rate))+'</b><small>'+label+' · '+esc(String(q.rate).replace('.',','))+' Bs. · '+esc(q.date.split('-').reverse().join('/'))+'</small>'
}
async function showBagRate(){
 const box=$('bagRate')
 box.hidden=true
 try{
  const q=await api('shop/quote?bag=1')
  if(box.isConnected&&q.rate){box.innerHTML='Subtotal en bolívares'+bsSummary(Math.round(total()*100),q);box.hidden=false}
 }catch{}
}
async function shopCheckout(){
 if(!entries().length)return showBag()
 modal('Finalizar pedido','<p id="checkoutWait">Preparando tu pedido…</p>'+button('bag','','Volver a la bolsa','text'))
 const wait=$('checkoutWait')
 let config,customer,balance,policy,profile
 try{[{customer,balance,policy,profile},config]=await Promise.race([Promise.all([api('shop/account?delivery=1'),api('shop/config')]),new Promise((_,reject)=>setTimeout(()=>reject(Error('Revisa la conexión e intenta de nuevo.')),12000))])}
 catch(e){if(wait.isConnected)wait.textContent=e.message;return}
 if(!wait.isConnected||!dlg.open)return
 shopAccount=customer
 if(!customer)return showCustomerAccount('register',shopCheckout)
 webOrderId??=crypto.randomUUID()
 const shipping=!!delivery,places=profile?.places||[]
 modal('Finalizar pedido','<form id="webCheckout"><p><b>Entrega y pago</b><br>'+esc(customer.first_name+' '+customer.last_name)+' · '+esc(customer.email)+'</p>'+
 (shipping?'<h3>Delivery a domicilio</h3>'+(places.length?'<label>Mis ubicaciones<select id="savedPlace"><option value="">Usar otra dirección</option>'+places.map((p,i)=>'<option value="'+i+'">'+esc(p.label)+' · '+esc(p.address.slice(0,35))+'</option>').join('')+'</select></label>':'')+'<label>Teléfono o WhatsApp<input name="phone" type="tel" autocomplete="tel" required maxlength="30" minlength="7"></label><label>Dirección y punto de referencia<textarea name="address" required minlength="5" maxlength="300" rows="2" placeholder="Sector, calle, casa o edificio"></textarea></label><div class="pinBox" id="destinationMap"></div><small>Desde Las Acacias · $0,55 por km en línea recta, mínimo $1,50. La tienda confirma la cobertura antes del despacho.</small>':'<p>Retiro en C.C. Lameda, local 10</p>')+
 '<small>'+rewardTerms(policy)+'</small>'+
 '<fieldset class="editor-options"><legend>Cupón y billetera</legend><label>Código de promoción<input name="promo" maxlength="24" autocapitalize="characters" autocomplete="off"></label><label><input type="checkbox" name="wallet" '+(balance>0?'':'disabled')+'> Usar billetera · '+usd(balance/100)+'</label><button id="applyCheckoutCredits" type="button" class="dashghost">Aplicar y actualizar total</button><small id="creditStatus" role="status"></small></fieldset>'+
 '<div id="paySummary" aria-live="polite"></div><label>Cómo quieres pagar<select name="method"><option value="store">'+(shipping?'Coordinar pago con la tienda':'Pagar en tienda al retirar')+'</option><option value="mobile">Pago móvil en Bs.</option><option value="transferBs">Transferencia en Bs.</option><option value="zelle">Zelle</option></select></label><div id="zelleProof" hidden><p id="paymentInfo"></p><div id="rateInfo" role="status"></div><label>Adjuntar captura del pago<input type="file" name="proof" accept="image/jpeg,image/png,image/webp"></label><small>La tienda verificará el abono antes de confirmar.</small></div><button class="btn red" type="submit">Enviar pedido</button></form>'+button('bag','','Volver a la bolsa','text'))
 const form=$('webCheckout'),method=form.elements.method,upload=form.elements.proof,submit=form.querySelector('button[type=submit]')
 let point=null,fee=0,km=0,quote=null,finalCents=0,due=0,credits=null,sequence=0
 const creditStatus=$('creditStatus'),applyCredits=$('applyCheckoutCredits')
 const linesForOrder=()=>entries().map(({id,q})=>({id,q}))
 const wantsCredits=()=>Boolean(form.elements.promo.value.trim()||form.elements.wallet?.checked)
 const deliveryData=()=>shipping&&point?{...point,address:form.elements.address.value,phone:form.elements.phone.value}:null
 function summarize(){
  const base=Math.round(total()*100),pending=wantsCredits()&&!credits
  finalCents=credits?.total??base+fee;due=credits?.due??finalCents
  $('paySummary').innerHTML='Productos · '+usd(base/100)+(shipping?(point?'<br>Delivery · '+km.toFixed(2)+' km · '+usd(fee/100):'<br>Marca el destino para calcular el envío.'):'')+
   (credits?.discount?'<br>Descuento · −'+usd(credits.discount/100):'')+(credits?.wallet?'<br>Billetera · −'+usd(credits.wallet/100):'')+
   (!shipping||point?'<br><b>'+(credits?'Por pagar ':'Total ')+usd(due/100)+'</b>':'')
  method.disabled=pending||Boolean(credits&&due===0)
  const pay=!method.disabled&&method.value!=='store'
  $('zelleProof').hidden=!pay;upload.required=pay
  const bs=['mobile','transferBs'].includes(method.value)
  const ready=(!shipping||point)&&!pending
  $('rateInfo').innerHTML=!bs?'':!ready?'Confirma la entrega y los descuentos antes de pagar.':quote?.rate?bsSummary(due,quote):quote?'Tasa no disponible. Coordina el pago con la tienda o selecciona otro método.':'Consultando la tasa…'
  $('paymentInfo').hidden=!ready||(bs&&!quote?.rate)
  upload.disabled=!pay||!ready||(bs&&!quote?.rate)
  submit.disabled=pay&&bs&&!quote?.rate

 }
 function invalidateCredits(){
  sequence++;credits=null;upload.value='';applyCredits.disabled=false
  creditStatus.textContent=wantsCredits()?'Aplica los cambios para actualizar el total y continuar.':''
  summarize()
 }
 form.elements.promo.oninput=invalidateCredits
 if(form.elements.wallet)form.elements.wallet.onchange=invalidateCredits
 applyCredits.onclick=async()=>{
  if(!wantsCredits())return invalidateCredits()
  if(shipping&&!point){creditStatus.textContent='Marca el destino antes de calcular el envío.';return}
  const requested=++sequence
  applyCredits.disabled=true
  try{
   const data=await api('shop/checkout-summary',{promo:form.elements.promo.value,wallet:!!form.elements.wallet?.checked,delivery:deliveryData(),lines:linesForOrder()})
   if(requested!==sequence||!form.isConnected)return
   credits=data;creditStatus.textContent='Total actualizado.';upload.value='';summarize()
  }catch(error){if(requested===sequence)creditStatus.textContent=error.message}
  finally{if(requested===sequence)applyCredits.disabled=false}
 }
 if(shipping){
  const select=$('savedPlace')
  function mapDestination(saved){
   const host=$('destinationMap')
   const next=host.cloneNode(false)
   host.replaceWith(next)
   function recalculate(p){
    if(!next.isConnected)return
    point=shopPin(p)
    const calc=deliveryPrice(config.origin,point)
    fee=calc?.fee||0;km=calc?.km||0;invalidateCredits()
   }
   pinMap(next,shopPin(saved),config.origin,p=>{if(select)select.value='';recalculate(p)})
   recalculate(saved)
  }
  mapDestination(null)
  if(select){
   select.onchange=()=>{
    const saved=places[select.value]
    form.elements.phone.value=saved?.phone||''
    form.elements.address.value=saved?.address||''
    mapDestination(saved)
   }
   for(const input of [form.elements.address,form.elements.phone])input.oninput=()=>select.value=''
  }
 }
 method.onchange=()=>{
  const pay=method.value!=='store';upload.value=''
  $('paymentInfo').textContent=(method.value==='zelle'?config.zelle:config.ves)||'Pide los datos de pago a la tienda por WhatsApp antes de transferir.'
  summarize()
  if(pay&&!quote?.rate&&method.value!=='zelle')api('shop/quote').catch(()=>({})).then(q=>{if(form.isConnected){quote=q;summarize()}})
 }
 summarize()
 form.onsubmit=async e=>{
  e.preventDefault()
  if(submit.disabled)return
  if(shipping&&!point){$('error').textContent='Marca el destino o usa tu ubicación.';$('destinationMap').scrollIntoView({block:'center'});$('destinationMap').querySelector('.pinStatus').textContent=$('error').textContent;return}
  if(wantsCredits()&&!credits){creditStatus.textContent='Pulsa Aplicar y actualizar total antes de enviar.';applyCredits.focus();return}
  const values=new FormData(form),mode=credits&&due===0?'wallet':method.value
  const data={id:webOrderId,method:mode,total:finalCents,due,promo:form.elements.promo.value,wallet:!!form.elements.wallet?.checked,delivery:deliveryData(),lines:linesForOrder()}
  if(['mobile','transferBs'].includes(mode))data.quote={rate:quote.rate,mode:quote.mode}
  submit.disabled=true;submit.textContent='Enviando…'
  try{
   if(mode!=='store'&&mode!=='wallet')data.proof=await proofData(upload.files[0])
   const order=await api('shop/order',data)
   bag={};webOrderId=null;counter();delivery=0
   modal('Pedido recibido','<p>Referencia <b>'+esc(order.id.slice(0,8).toUpperCase())+'</b> · '+usd(order.total/100)+'</p><p>'+(shipping?'La tienda confirmará el delivery contigo. ':'Retiro en el local. ')+(mode==='wallet'?'Pedido pendiente de confirmación.':mode!=='store'?'Captura recibida. Pago pendiente de verificación.':'Pedido pendiente de confirmación.')+'</p>'+button('close','','Entendido','btn red'))
  }catch(err){if(form.isConnected&&err.status===401)return showCustomerAccount('login',shopCheckout)
   if(form.isConnected){$('error').textContent=err.message;$('error').scrollIntoView({block:'nearest'});submit.disabled=false;submit.textContent='Enviar pedido'}}
 }
}
function fulfillment(order){
 const info=JSON.parse(order.items)[0]?.checkout,d=info?.shipping
 const pay=({mobile:'Pago móvil en Bs.',transferBs:'Transferencia en Bs.',zelle:'Zelle',wallet:'Pagado con billetera',complimentary:'Sin monto por cobrar'})[info?.method||order.method]||(d?'Pago por coordinar':'Pago en tienda')
 const deliveryState={pendiente:'Esperando a Ruta 7',recibido:'Recibido por Ruta 7',asignado:'Conductor asignado',en_camino:'En camino',entregado:'Entregado',cancelado:'Delivery cancelado'}
 return (order.ruta7&&order.status==='confirmed'?'<strong>Ruta 7 · '+esc(deliveryState[order.ruta7])+'</strong><br>':'')+pay+(info?.quote?'<br>'+bsSummary(info.due??order.total_cents,info.quote):'')+(info?.wallet?'<br>Billetera · '+usd(info.wallet/100)+' · Restante '+usd(info.due/100):'')+(info?.discount?'<br>Descuento · '+usd(info.discount/100):'')+(d?'<p><b>Delivery · '+d.km+' km · '+usd(d.fee/100)+'</b><br>'+esc(d.address)+'<br>'+esc(d.phone)+' · <a href="https://www.google.com/maps/search/?api=1&amp;query='+encodeURIComponent(d.lat+','+d.lng)+'" target="_blank" rel="noopener">Ver destino</a></p>':' · Retiro en tienda')
}
let webOrders=[]
function shopOrdersHTML(orders,review){
 const labels={pending:'Pendiente de revisión',confirmed:'Confirmado',rejected:'Rechazado',cancelled:'Anulado'}
 return orders.length?orders.map(order=>'<article class="web-order"><div class="row between"><b>'+esc(order.id.slice(0,8).toUpperCase())+' · '+usd(order.total_cents/100)+'</b><span>'+esc(labels[order.status])+'</span></div><small>'+esc(fmtDate(order.created))+' · '+fulfillment(order)+'</small>'+(review?'<p>'+esc(order.name)+' · '+esc(order.email)+'</p>':'')+'<ul>'+JSON.parse(order.items).map(line=>'<li>'+line.q+' × '+esc(line.name)+(!review&&order.status==='confirmed'?button('see-reviews',line.id,'Calificar','text'):'')+'</li>').join('')+'</ul>'+(review&&order.has_proof?'<a href="/api/shop/proof?id='+encodeURIComponent(order.id)+'" target="_blank" rel="noopener">Ver captura privada</a>':'')+(review&&order.status==='pending'?'<div class="row">'+button('web-confirm',order.id,order.has_proof?'Confirmar pago':'Registrar cobro','dashcta')+button('web-reject',order.id,'Rechazar','dashghost')+'</div>':'')+(review&&order.has_sale?'<div class="row">'+button('receipt',order.id,'Ver comprobante','dashghost')+'</div>':'')+'</article>').join(''):'<p>Aún no hay pedidos.</p>'
}
async function onlineOrders(){
 $('dashcontent').innerHTML='<section class="dsection">Cargando pedidos…</section>'
 try{
  const rows=await api('shop/review')
  if(section!=='web-orders')return
  webOrders=rows
  $('dashcontent').innerHTML='<section class="dsection"><div class="row">'+button('dashnav','store-settings','Configurar pagos y delivery','dashghost')+'</div>'+shopOrdersHTML(rows,true)+'</section>'
 }
 catch(err){if(section==='web-orders')$('dashcontent').textContent=err.message}
}

function confirmOnlineOrder(id){
 const order=webOrders.find(order=>order.id===id)
 if(!order||order.status!=='pending')return
 const zelle=order.method==='zelle',meta=JSON.parse(order.items)[0]?.checkout
 const covered=['wallet','complimentary'].includes(meta?.method)
 const methods=['Efectivo USD','Efectivo Bs','Pago móvil','Zelle','Transferencia','Transferencia Bs','Punto de venta']
 const select='<label>Método de pago<select name="paymentMethod" required><option value="">Selecciona cómo cobraste</option>'+methods.map(method=>'<option>'+esc(method)+'</option>').join('')+'</select></label>'
 modal('Confirmar cobro','<form id="webPayment" class="stack"><p>Total <b>'+usd(order.total_cents/100)+'</b></p>'+(meta?.wallet?'<p>Billetera '+usd(meta.wallet/100)+' · Cobro restante '+usd(meta.due/100)+'</p>':'')+'<p>'+(covered?'Confirma el pedido. El cliente no tiene saldo pendiente.':zelle?'Confirma después de comprobar el abono por Zelle.':'Verifica el abono y la tasa antes de registrar el cobro.')+'</p>'+(covered||zelle?'':select)+'<div id="webPayRate" hidden><label>Tasa utilizada para el cobro en Bs.<input name="rate" type="number" min="0.000001" step="any" inputmode="decimal" disabled></label><small id="webRateStatus" aria-live="polite"></small></div><label>Referencia de pago (opcional)<input name="reference" maxlength="100"></label><button class="dashcta">Registrar venta y emitir comprobante</button></form>')
 const form=$('webPayment'),rate=form.elements.rate,method=form.elements.paymentMethod
 let rateRequest=0
 if(method)method.onchange=async()=>{
  const bolivars=['Efectivo Bs','Pago móvil','Transferencia Bs','Punto de venta'].includes(method.value)
  const request=++rateRequest
  $('webPayRate').hidden=!bolivars
  rate.disabled=!bolivars
  rate.required=bolivars
  if(!bolivars||rate.value)return
  const status=$('webRateStatus')
  if(meta?.quote){
   rate.value=meta.quote.rate;rate.readOnly=true
   status.innerHTML=bsSummary(meta.due??order.total_cents,meta.quote)
   return
  }
  status.textContent='Consultando tasa BCV…'
  try{
   const quote=await api('shop/quote');if(!quote.rate)throw Error()
   if(request!==rateRequest||!form.isConnected)return
   if(!rate.value){rate.value=quote.rate;status.textContent='Tasa '+(quote.mode==='manual'?'manual':quote.mode+' BCV')+' del '+quote.date+'. Puedes ajustar la tasa al cobro recibido.'}
   else status.textContent=''
  }catch{
   if(request===rateRequest&&form.isConnected)status.textContent='Escribe la tasa usada para el cobro.'
  }
 }
 if(method&&['mobile','transferBs'].includes(meta?.method)){method.value=meta.method==='mobile'?'Pago móvil':'Transferencia Bs';method.disabled=true;method.onchange()}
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
function cameraScannerFields(label='Usar cámara'){
 return '<button type="button" id="scanCamera" class="dashghost">'+label+'</button><div id="scanFrame" class="scan-frame" hidden><video id="scanVideo" playsinline muted aria-hidden="true"></video><div class="scan-guide" aria-hidden="true"></div><span class="scan-hint">Centra las barras en el recuadro</span></div><small id="scanStatus" aria-live="polite"></small>'
}
function scannerFields(){
 return '<div class="row scan-fields"><input id="scanValue" aria-label="Código de barras" placeholder="Escanea o escribe el código" autocomplete="off"><button type="button" id="scanApply" class="dashghost">Agregar</button></div>'+cameraScannerFields()+'<div id="claimBarcode" hidden></div>'
}
let scannerLibrary
function bindCamera(accept){
 const camera=$('scanCamera'),video=$('scanVideo'),frame=$('scanFrame'),status=$('scanStatus')
 const label=camera.textContent
 function close(){
  stopScan();frame.hidden=true;camera.textContent=label
 }
 camera.onclick=async()=>{
  if(!frame.hidden){close();status.textContent='';return}
  const run=++scanRun
  camera.disabled=true
  frame.hidden=false
  camera.textContent='Cerrar cámara'
  status.textContent='Abriendo la cámara trasera…'
  try{
   if(!window.ZXing){
    await (scannerLibrary??=new Promise((resolve,reject)=>{
     const script=document.createElement('script')
     script.src='/scanner.js?v=1'
     script.onload=resolve;script.onerror=reject;document.head.append(script)
    }).catch(error=>{scannerLibrary=null;throw error}))
   }
   if(run!==scanRun||!video.isConnected)return
   const formats=['EAN_13','EAN_8','UPC_A','UPC_E','CODE_128','CODE_39','ITF'].map(key=>ZXing.BarcodeFormat[key])
   const reader=scanReader=new ZXing.BrowserMultiFormatReader(new Map([[ZXing.DecodeHintType.POSSIBLE_FORMATS,formats]]))
   let visibleCode='',lastSeen=0
   await reader.decodeFromConstraints({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}},video,result=>{
    if(run!==scanRun||!result)return
    const code=result.getText(),now=Date.now()
    const isNew=code!==visibleCode||now-lastSeen>1800
    visibleCode=code;lastSeen=now
    if(isNew)accept(code,close)
   })
   if(run!==scanRun||!video.isConnected)reader.reset()
   else if(status.textContent==='Abriendo la cámara trasera…')status.textContent=''
  }catch(error){
   if(run===scanRun){
    close()
    status.textContent=error.name==='NotAllowedError'?'Permite el acceso a la cámara en el navegador o escribe el código.':'Cámara no disponible. Puedes escribir el código o usar un lector.'
   }
  }finally{camera.disabled=false}
 }
}
function bindScanner(accept,success='agregado.') {
 const input=$('scanValue'),status=$('scanStatus')
 const claim=$('claimBarcode')
 const submit=(value,closeCamera)=>{
  const item=findCode(value)
  claim.hidden=true
  if(!item){
   const barcode=scannedKey(value)
   status.textContent='Código sin asignar.'
   if(!['owner','manager'].includes(role)||!/^[A-Z0-9._-]{3,64}$/.test(barcode))return
   if(closeCamera)closeCamera()
   else if(!$('scanFrame').hidden)$('scanCamera').click()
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
  if(status.isConnected){status.textContent=accepted?item.n+' '+success:'Revisa las existencias.';input.value='';if(!closeCamera)input.focus()}
 }
 input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();submit(input.value)}}
 $('scanApply').onclick=()=>submit(input.value)
 bindCamera(submit)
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
  for(let bit=8;bit>=0;bit--){const width=pattern&(1<<bit)?3:1;if(bit%2===0)bars.push('M'+offset+' 0h'+width+'v34h-'+width+'z');offset+=width}
  offset++
 }
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+(offset+10)+' 34" role="img" aria-label="'+code+'"><path d="'+bars.join('')+'"/></svg>'
}
function printLabels(items){
 if(!items.length)return toast('No hay artículos para imprimir.')
 const label=item=>'<article><b>'+esc(item.n)+'</b>'+labelBars(codeOf(item))+codeOf(item)+'</article>'
 modal('Etiquetas','<div id="labelActions"><button type="button" class="dashghost" data-action="close">← Volver al inventario</button><button class="dashcta" id="printAll" type="button">Imprimir ('+items.length+')</button></div><div id="labelPages"><button type="button" class="dashghost" id="prevLabel">Anterior</button><span id="labelRange" aria-live="polite"></span><button type="button" class="dashghost" id="nextLabel">Siguiente</button></div><div class="labelSheet" id="labelPreview"></div>')
 let page=0
 const size=12
 function showPage(){
  const start=page*size,end=Math.min(start+size,items.length)
  $('labelPreview').innerHTML=items.slice(start,end).map(label).join('')
  $('labelPages').hidden=items.length<=size
  $('labelRange').textContent=(start+1)+'–'+end+' de '+items.length
  $('prevLabel').disabled=page===0
  $('nextLabel').disabled=end===items.length
  dlg.scrollTop=0
 }
 $('prevLabel').onclick=()=>{if(page){page--;showPage()}}
 $('nextLabel').onclick=()=>{if((page+1)*size<items.length){page++;showPage()}}
 showPage()
 $('printAll').onclick=()=>{
  const paper=document.createElement('div')
  paper.className='labelSheet';paper.id='labelPaper'
  paper.innerHTML=items.map(label).join('')
  document.body.append(paper)
  const cleanup=()=>paper.remove()
  window.addEventListener('afterprint',cleanup,{once:true})
  dlg.addEventListener('close',cleanup,{once:true})
  try{window.print()}catch{cleanup();toast('No se pudo abrir la impresión.')}
 }
}
async function storeSettingsPage(){
 $('dashcontent').innerHTML='<section class="dsection">Cargando configuración…</section>'
 try{
  const {profile,zelle,baseOrigin}=await api('shop/store-profile')
  if(section!=='store-settings')return
  const field=(key,label,value,attrs='')=>'<label>'+label+'<input name="'+key+'" value="'+esc(value)+'" '+attrs+'></label>'
  $('dashcontent').innerHTML='<section class="dsection"><form id="storeProfileForm" class="form-grid"><h2 class="full">Datos del negocio</h2>'+
   field('tradeName','Nombre comercial',profile.tradeName,'required maxlength="120"')+
   field('legalName','Razón social',profile.legalName,'maxlength="180"')+
   field('rif','RIF de la tienda',profile.rif,'maxlength="20" placeholder="J-12345678-9" autocapitalize="characters"')+
   field('phone','Teléfono',profile.phone,'type="tel" maxlength="36"')+
   field('email','Correo de contacto',profile.email,'type="email" maxlength="180"')+
   field('address','Dirección comercial',profile.address,'maxlength="250"')+
   '<p class="full">Estos datos aparecen en los nuevos comprobantes comerciales.</p><h2 class="full">Pagos y delivery</h2>'+
   '<label class="full" style="display:flex;align-items:center;gap:12px;cursor:pointer"><input type="checkbox" role="switch" name="showBagBs" style="width:24px;height:24px;min-height:0;flex:none;accent-color:#123660"><span>Mostrar subtotal en bolívares en la bolsa</span></label>'+
   '<small class="full">Aunque lo ocultes, el cliente verá el monto al elegir Pago móvil o transferencia en Bs.</small>'+
   '<label class="full">Tasa para compras web en Bs.<select name="rateMode"><option value="USD">Dólar BCV</option><option value="EUR">Euro BCV</option><option value="manual">Otra tasa manual</option></select></label>'+
   field('manualRate','Bolívares por unidad de precio',profile.deliverySettings?.manualRate||'','inputmode="decimal" maxlength="20"')+
   '<small class="full" id="rateExample"></small>'+
   field('ves','Datos públicos para Pago móvil o transferencia en Bs.',profile.deliverySettings?.ves||'','maxlength="240"')+
   '<section class="full"><h3>Salida del delivery</h3><p>Marca el local en el mapa y guarda la configuración.</p><input name="origin" type="hidden"><div class="pinBox" id="originMap"></div></section>'+
   field('zelle','Nombre y correo o teléfono de Zelle',zelle,'maxlength="180"')+
   '<p class="full">El cliente verá estos datos al elegir Zelle.</p><button class="dashcta full" type="submit">Guardar configuración</button><p id="profileStatus" class="full" role="status"></p></form></section>'
  const fields=$('storeProfileForm').elements
  fields.showBagBs.checked=profile.deliverySettings?.showBagBs===true
  fields.rateMode.value=profile.deliverySettings?.rateMode||'USD'
  fields.rateMode.onchange=()=>{
   const manual=fields.rateMode.value==='manual'
   fields.manualRate.disabled=!manual;fields.manualRate.required=manual;fields.manualRate.parentElement.hidden=!manual
   $('rateExample').textContent='El total web se multiplica por la tasa elegida al pagar en Bs. Zelle conserva el precio en dólares.'+(manual?' La tasa manual sigue vigente hasta que la cambies.':'')
  }
  fields.rateMode.onchange()
  pinMap($('originMap'),profile.deliverySettings?.origin||baseOrigin,null,p=>$('storeProfileForm').elements.origin.value=JSON.stringify(p))
  $('storeProfileForm').onsubmit=async event=>{
   event.preventDefault()
   const submit=event.submitter,form=event.currentTarget,status=$('profileStatus')
   submit.disabled=true
   try{
    const saved=await api('shop/store-profile',{...Object.fromEntries(new FormData(form)),showBagBs:fields.showBagBs.checked})
    form.elements.rif.value=saved.profile.rif
    status.textContent='Configuración guardada.'
   }catch(error){status.textContent=error.message}
   finally{submit.disabled=false}
  }
 }catch(error){if(section==='store-settings')$('dashcontent').textContent=error.message}
}

function rutaLists(data){
 const status={pendiente:'Esperando a Ruta 7',recibido:'Recibido por Ruta 7',asignado:'Conductor asignado',en_camino:'En camino',entregado:'Entregado',cancelado:'Cancelado'}
 const shipments=data.manual.map(m=>'<article class="web-order"><strong>'+esc(m.destino.nombre)+' · '+esc(status[m.state])+'</strong><p>'+esc(m.destino.direccion)+'</p><small>'+esc(fmtDate(m.created))+' · '+esc(m.id.slice(7,15))+'</small></article>').join('')
 const sales=data.sales.map(s=>'<article class="web-order"><strong>'+esc(s.referencia)+' · '+(s.anulada?'Anulada':usd(s.total))+'</strong>'+(!s.anulada&&s.netCents!=null?'<p>Neto estimado tras el 15 % · '+usd(s.netCents/100)+'</p>':'')+'<p>'+JSON.parse(s.items).map(i=>i.q+' × '+esc(i.n)).join('<br>')+'</p><small>'+esc(fmtDate(s.created))+'</small> '+button('receipt',s.id,'Ver comprobante','dashghost')+'</article>').join('')
 return '<h3>Envíos manuales recientes</h3>'+(shipments||'<p>Aún no hay solicitudes.</p>')+'<h3>Ventas de Ruta 7</h3>'+(sales||'<p>Aún no se han recibido ventas.</p>')
}
function rutaRequest(pickup){
 const id=crypto.randomUUID()
 let point=null
 modal('Solicitar envío','<form id="rutaDelivery" class="pinBox"><strong>Recoger en la tienda</strong><p>'+esc(pickup.direccion)+'</p><label>Quién recibe<input name="nombre" maxlength="70" required autocomplete="off"></label><label>Teléfono del destinatario<input name="telefono" type="tel" maxlength="30" required></label><label>Dirección y referencia<textarea name="direccion" required minlength="5" maxlength="300"></textarea></label><b>Marca el destino</b><div id="rutaMap" class="pinBox"></div><strong id="rutaEstimate"></strong><small>Envío sin cobro al destinatario. No registra otra venta. La tarifa es una estimación de la tienda.</small><button class="dashcta" id="rutaSubmit">Solicitar a Ruta 7</button><p id="rutaError" role="alert"></p></form>')
 pinMap($('rutaMap'),null,pickup,p=>{
  point=p
  const q=deliveryPrice(pickup,p)
  if($('rutaEstimate'))$('rutaEstimate').textContent=q.km+' km en línea recta · Estimado '+usd(q.fee/100)
 })
 $('rutaDelivery').onsubmit=async e=>{
  e.preventDefault()
  const submit=$('rutaSubmit'),error=$('rutaError')
  if(!point){error.textContent='Marca el destino en el mapa.';return}
  const destino={...point,...Object.fromEntries(new FormData(e.currentTarget))}
  if(!confirm('¿Solicitar envío desde '+pickup.direccion+' hasta '+destino.direccion+'?'))return
  submit.disabled=true
  try{
   await api('ruta7-admin',{action:'manual',retiro:pickup,destino,id})
   if(submit.isConnected)dlg.close()
   toast('Solicitud registrada. Esperando a Ruta 7.')
   if(section==='ruta7')await rutaPage()
  }catch(err){submit.disabled=false;error.textContent=err.message}
 }
}
async function rutaPage(){
 const panel=$('dashcontent')
 panel.textContent='Consultando conexión…'
 try{
  const data=await api('ruta7-admin'),{enabled,market,pickup}=data
  if(section!=='ruta7')return
  panel.innerHTML='<section class="dsection stack"><h2>Recoger en la tienda</h2><p>'+esc(pickup.direccion)+'</p><div class="row" style="flex-wrap:wrap"><button id="rutaSend" class="dashcta" '+(enabled?'':'disabled')+'>Solicitar envío</button>'+button('dashnav','store-settings','Configurar salida','dashghost')+'</div><small>'+(enabled?'El seguimiento de los pedidos de la tienda está en Pedidos web.':'Primero activa la conexión con Ruta 7.')+'</small></section>'+
   '<section class="dsection stack"><h2>Conexión con Ruta 7</h2><b>'+(enabled?'Clave activa':'Sin activar')+'</b><p>Al activar, Ruta 7 podrá consultar el nombre, teléfono y dirección de entregas manuales y pedidos nuevos con delivery cuyo cobro se haya confirmado.</p><button class="dashghost" id="rutaKey">'+(enabled?'Revocar clave':'Activar y generar clave')+'</button>'+
   '<h3>Catálogo y ventas · '+(market?'Habilitado':'Deshabilitado')+'</h3><p>Ruta 7 recibe el catálogo y registra ventas pagadas. El precio y la oferta de cada unidad se dividen entre 0,85. Por ejemplo, $8,50 en tienda son $10,00 en Ruta 7. La caja conserva sus precios. Solo actívalo cuando Luis vincule esta tienda.</p><button id="rutaMarket" class="dashghost" '+(enabled?'':'disabled')+'>'+(market?'Desactivar':'Activar')+' catálogo y ventas</button><a href="/api/ruta7/v1" target="_blank" rel="noopener">Guía para Luis</a><a href="/api/ruta7/v1/ejemplo" target="_blank" rel="noopener">Ejemplo sin datos reales</a><p id="rutaNote" role="status"></p></section><section id="rutaLists" class="dsection stack">'+rutaLists(data)+'</section>'
  $('rutaSend').onclick=()=>rutaRequest(pickup)
  $('rutaMarket').onclick=async e=>{
   if(!confirm(market?'¿Detener la conexión del catálogo y las ventas?':'¿Permitir que Ruta 7 consulte el catálogo y registre ventas que descuentan inventario?'))return
   const btn=e.currentTarget
   btn.disabled=true
   try{await api('ruta7-admin',{action:'market',enabled:!market});if(section==='ruta7')await rutaPage()}
   catch(err){btn.disabled=false;if($('rutaNote'))$('rutaNote').textContent=err.message}
  }
  $('rutaKey').onclick=async e=>{
   const b=e.currentTarget
   if(!confirm(enabled?'Se detendrá la sincronización de Ruta 7. Los envíos abiertos se conservarán para la próxima conexión.':'¿Permitir que el servidor con esta clave reciba los nuevos deliveries confirmados y actualice su estado?'))return
   b.disabled=true
   try{
    const result=await api('ruta7-admin',{action:enabled?'revoke':'create'})
    if(section!=='ruta7')return
    if(result.token){
     modal('Clave de Ruta 7','<p>Solo se muestra una vez. Guárdala en el servidor de Ruta 7 como RUTA7_TOKEN. Compártela por un gestor de contraseñas.</p><input id="rutaSecret" readonly type="password" autocomplete="off"><button id="copyRuta" class="dashcta">Copiar clave</button><small id="rutaCopied" role="status"></small>')
     const field=$('rutaSecret')
     field.value=result.token
     $('copyRuta').onclick=async()=>{
      try{await navigator.clipboard.writeText(field.value);$('rutaCopied').textContent='Clave copiada.'}
      catch{field.type='text';field.select();$('rutaCopied').textContent='Copia la clave seleccionada.'}
     }
     dlg.addEventListener('close',()=>{field.value=''}, {once:true})
    }
    await rutaPage()
   }catch(err){b.disabled=false;if($('rutaNote'))$('rutaNote').textContent=err.message}
  }
 }catch(err){if(section==='ruta7')panel.textContent=err.message}
}

let rutaRefreshing=false
setInterval(async()=>{
 if(document.hidden||rutaRefreshing)return
 if(admin&&owner&&section==='ruta7'&&!dlg.open&&$('rutaLists')){
  const el=$('rutaLists')
  rutaRefreshing=true
  try{const data=await api('ruta7-admin');if(el.isConnected)el.innerHTML=rutaLists(data)}
  catch{if(el.isConnected)el.textContent='Sin conexión. Reintentando…'}finally{rutaRefreshing=false}
  return
 }
 const historyBox=$('shopHistory')
 const reviewing=admin&&owner&&section==='web-orders'&&!dlg.open
 if(!reviewing&&!(historyBox&&dlg.open))return
 rutaRefreshing=true
 try{
  if(reviewing){
   const rows=await api('shop/review')
   if(section==='web-orders'&&!dlg.open&&JSON.stringify(rows)!==JSON.stringify(webOrders)){
    webOrders=rows
    $('dashcontent').innerHTML='<section class="dsection"><div class="row">'+button('dashnav','store-settings','Configurar pagos y delivery','dashghost')+'</div>'+shopOrdersHTML(rows,true)+'</section>'
   }
  }else{
   const data=await api('shop/account')
   if(historyBox.isConnected&&dlg.open&&data.customer)historyBox.innerHTML=shopOrdersHTML(data.orders,false)
  }
 }catch{/* Retry on the next visible interval. */}finally{rutaRefreshing=false}
},15000)

Object.assign(dashIcons,{
 profile:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 8 0 0 1 16 0',
 pin:'M12 22S4 14 4 9a8 8 0 1 1 16 0c0 5-8 13-8 13ZM15 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 bell:'M4 17h16l-2-4V9a6 6 0 1 0-12 0v4ZM10 20q2 3 4 0',
 send:'M12 15V2M7 7l5-5 5 5M6 10H4v11h16V10h-2',
 refresh:'M20 10a8 8 0 1 0 0 5M20 4v6h-6',
 camera:'M3 7h4l2-3h6l2 3h4v13H3ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 helpchat:'M21 11a9 9 0 0 1-12 9l-6 1 2-5a9 9 0 1 1 16-5ZM8 10h8m-8 4h5',
 exit:'M11 3H4v18h7M9 12h12m-5-5 5 5-5 5'
})
function profileAvatar(c,photo){
 return photo?'<img alt="Foto de perfil" src="'+esc(photo)+'">':c?esc((c.first_name[0]+c.last_name[0]).toUpperCase()):navIcon('profile')
}
const backProfile=()=>button('browser-tools','','Volver a mi cuenta','text')
async function openCustomerHub(page='main'){
 modal('Mi cuenta','<p id="hubWait">Cargando tu cuenta…</p>')
 const wait=$('hubWait')
 let d
 try{d=await api('shop/account?profile=1')}catch{if(wait.isConnected)wait.innerHTML='No se pudo cargar el perfil. '+button('browser-tools','','Reintentar','text');return}
 if(!dlg.open||!wait.isConnected)return
 const c=shopAccount=d.customer,p=d.profile
 if(c&&page==='places')return addressBook(d)
 const row=(icon,label,action,detail='')=>button(action,'',label,'hubRow',navIcon(icon)+'<span>'+label+'</span>'+(detail?'<small>'+detail+'</small>':'')+'<i aria-hidden="true">›</i>')
 const stat=(icon,value,label,action)=>button(action,'',label,'hubStat',navIcon(icon)+'<b>'+value+'</b><span>'+label+'</span>')
 const joined=p?.joined?'Cliente desde '+new Date(p.joined+'T12:00:00Z').toLocaleDateString('es-VE',{month:'long',year:'numeric',timeZone:'UTC'}):'Cliente de Tu Encarguito'
 const go=c?'hub-edit':'shop-account'
 const identity='<div class="hubTop">'+button(go,'',c?'Cambiar foto':'Iniciar sesión','hubAvatar',profileAvatar(c,p?.avatar)+(c?'<i>'+navIcon('camera')+'</i>':''))+'<div><strong>'+ (c?esc(c.first_name+' '+c.last_name):'Te damos la bienvenida')+'</strong><small>'+(c?joined:'Inicia sesión para ver tus pedidos y puntos.')+'</small></div></div>'
 const stats=c?'<div class="hubStats">'+stat('loyalty',d.points,'Mis puntos','hub-points')+stat('expenses',p.orders,'Pedidos','hub-orders')+stat('wallet',usd(d.balance/100),'Billetera','hub-wallet')+'</div>':'<div class="hubLogin">'+button('shop-account','','Iniciar sesión','btn')+button('shop-register','','Crear cuenta','btn light')+'</div>'
 const main=c?'<h3>Mi cuenta</h3><div class="hubGroup">'+row('profile','Editar perfil','hub-edit')+row('pin','Mis ubicaciones','hub-places',p.places.length||'')+row('tasks','Mis pedidos','hub-orders')+'</div>':''
 modal('Más','<div id="customerHub">'+identity+'<div class="hubBody">'+stats+main+'<h3>Beneficios</h3><div class="hubGroup">'+(c?row('loyalty','Puntos de fidelidad','hub-points')+row('wallet','Mi billetera','hub-wallet'):'')+row('coupons','Ver ofertas','hub-sale')+row('bell','Avisos de ofertas','customer-offers')+'</div><h3>Ayuda y tienda</h3><div class="hubGroup">'+row('helpchat','Chat en vivo','contact')+row('send','Compartir tienda','share-store')+row('refresh','Recargar página','reload-store')+'</div>'+(c?button('shop-logout','','Cerrar sesión','hubExit',navIcon('exit')+'Cerrar sesión'):'')+'</div></div>')
 $('customerHub').onclick=e=>{
  const a=e.target.closest('button')?.dataset.action
  if(!a?.startsWith('hub-'))return
  e.stopPropagation()
  if(a==='hub-sale'){dlg.close();reset();$('sort').value='promo';render();$('shop').scrollIntoView();return}
  if(a==='hub-edit')return editShopProfile(d)
  if(a==='hub-places')return addressBook(d)
  if(a==='hub-orders')return modal('Mis pedidos',backProfile()+'<div id="shopHistory">'+shopOrdersHTML(d.orders,false)+'</div>')
  const points=a==='hub-points'
  modal(points?'Mis puntos':'Mi billetera','<section class="loyalty-card"><h3>'+(points?'Puntos de fidelidad':'Saldo disponible')+'</h3>'+
   (points?'<b>'+d.points+' de '+d.policy.goal+' puntos</b><progress max="'+d.policy.goal+'" value="'+Math.min(d.points,d.policy.goal)+'" aria-label="Progreso"></progress><p>'+rewardTerms(d.policy)+'</p><small>No cuentan el envío ni el importe pagado con saldo.</small>':'<b>'+usd(d.balance/100)+'</b><p>Al finalizar tu compra, selecciona «Usar billetera» y actualiza el total.</p>')+
   '<p>Recompensas acumuladas · '+usd(d.earned/100)+'</p></section>'+backProfile())
 }
}
async function saveShopProfile(d,change,form){
 const controls=form.querySelectorAll('button')
 controls.forEach(b=>b.disabled=true)
 try{
  await api('shop/profile',{...change,account:d.customer.email,revision:d.profile.revision})
  if(form.isConnected&&dlg.open)await openCustomerHub(change.mode==='places'?'places':'main')
 }catch(e){if(form.isConnected){$('error').textContent=e.message;controls.forEach(b=>b.disabled=false)}}
}
function editShopProfile(d){
 const c=d.customer
 let avatar=d.profile.avatar
 modal('Editar perfil','<form id="shopIdentity" class="stack"><div class="hubAvatar" id="previewAvatar">'+profileAvatar(c,avatar)+'</div><label class="text center">Cambiar foto<input id="avatarFile" type="file" accept="image/*" hidden></label><button type="button" class="text" id="clearAvatar">Quitar foto</button><label>Nombre<input name="first_name" autocomplete="given-name" required maxlength="70" value="'+esc(c.first_name)+'"></label><label>Apellido<input name="last_name" autocomplete="family-name" required maxlength="70" value="'+esc(c.last_name)+'"></label><small>Tu foto solo aparece en tu cuenta.</small><button class="btn" type="submit">Guardar cambios</button></form>'+backProfile())
 const form=$('shopIdentity'),file=$('avatarFile'),clear=$('clearAvatar'),submit=form.querySelector('[type=submit]')
 const preview=()=>{clear.hidden=!avatar;$('previewAvatar').innerHTML=profileAvatar(c,avatar)}
 preview()
 clear.onclick=()=>{avatar='';file.value='';preview()}
 file.onchange=async()=>{
  const image=file.files[0]
  if(!image)return
  clear.disabled=submit.disabled=file.disabled=true;$('error').textContent=''
  try{
   if(image.size>16000000||!image.type.startsWith('image/'))throw Error()
   const bitmap=await createImageBitmap(image)
   try{
    const canvas=document.createElement('canvas'),s=Math.min(bitmap.width,bitmap.height)
    canvas.width=canvas.height=320
    canvas.getContext('2d').drawImage(bitmap,(bitmap.width-s)/2,(bitmap.height-s)/2,s,s,0,0,320,320)
    avatar=canvas.toDataURL('image/jpeg',.84)
    if(form.isConnected)preview()
   }finally{bitmap.close()}
  }catch{if(form.isConnected)$('error').textContent='Usa una foto en JPG o PNG de hasta 16 MB.'}
  finally{clear.disabled=submit.disabled=file.disabled=false}
 }
 form.onsubmit=e=>{e.preventDefault();if(!submit.disabled)saveShopProfile(d,{mode:'identity',avatar,first_name:form.elements.first_name.value,last_name:form.elements.last_name.value},form)}
}
function addressBook(d){
 const places=d.profile.places
 modal('Mis ubicaciones','<div id="addressBook" class="stack">'+(places.map((p,i)=>'<article class="placeCard"><b>'+esc(p.label)+'</b><p>'+esc(p.address)+'</p><small>'+esc(p.phone)+'</small><div class="row between"><button class="text" data-edit="'+i+'">Editar</button><button class="text" data-remove="'+i+'">Eliminar</button></div></article>').join('')||'<p>Guarda tu casa o trabajo para elegirlos al pedir delivery.</p>')+(places.length<10?'<button type="submit" class="btn" data-edit="-1">Añadir ubicación</button>':'')+'</div>'+backProfile())
 const box=$('addressBook')
 box.onclick=e=>{
  const b=e.target.closest('button');if(!b)return
  if(b.dataset.edit!=null)return placeEditor(d,+b.dataset.edit)
  if(b.dataset.remove!=null&&confirm('¿Eliminar esta ubicación?'))saveShopProfile(d,{mode:'places',places:places.filter((_,i)=>i!==+b.dataset.remove)},box)
 }
}
function placeEditor(d,index){
 const places=d.profile.places,old=places[index]
 let pin=shopPin(old)
 modal(old?'Editar ubicación':'Añadir ubicación','<form class="stack" id="placeEditor"><label>Nombre del lugar<input name="label" placeholder="Casa, trabajo…" maxlength="70" required value="'+esc(old?.label||'')+'"></label><label>Teléfono<input name="phone" type="tel" required maxlength="30" value="'+esc(old?.phone||'')+'"></label><label>Dirección y referencia<textarea name="address" rows="2" required minlength="5" maxlength="300">'+esc(old?.address||'')+'</textarea></label><div class="pinBox" id="placeMap"></div><button class="btn" type="submit">Guardar ubicación</button></form><button class="text" id="placesBack">Volver a mis ubicaciones</button>')
 $('placesBack').onclick=()=>addressBook(d)
 pinMap($('placeMap'),pin,null,p=>pin=p)
 $('placeEditor').onsubmit=e=>{
  e.preventDefault()
  if(!pin){$('error').textContent='Marca el punto en el mapa o usa tu ubicación actual.';return}
  const item={...Object.fromEntries(new FormData(e.target)),...pin}
  const updated=places.slice();updated[index<0?places.length:index]=item
  saveShopProfile(d,{mode:'places',places:updated},e.target)
 }
}
