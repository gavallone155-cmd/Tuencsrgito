const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'private, no-store'}})
const fail=(msg='Revisa los datos.',status=400)=>json({error:msg},status)
const validPrice=p=>Number.isFinite(p)&&p>=0.01&&p<1000000&&Math.abs(p*100-Math.round(p*100))<0.000001
const paymentMethods=['Pago móvil','Zelle','Transferencia','Efectivo USD','Efectivo Bs','Punto de venta','Otro']
const orderStates=['pending','ordered','transit','ready','delivered','cancelled']
const validDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d
const categories=['Ropa','Calzado','Bolsos','Accesorios','Belleza','Infantil','Hogar','Tecnología','Otros']
const barcodeKey=value=>{const code=String(value??'').trim().toUpperCase();return /^\d{8,14}$/.test(code)?code.replace(/^0+(?=\d)/,''):code}
const campaignDay=()=>new Date(Date.now()-14400000).toISOString().slice(0,10)
async function bannerConfig(db){
 const row=await db.prepare("SELECT value FROM shop_settings WHERE key='banners'").first()
 return row?JSON.parse(row.value):{revision:'',rows:null}
}
async function saveBanners(db,input){
 const current=await bannerConfig(db)
 if(input.revision!==current.revision)return fail('Los banners cambiaron. Vuelve a abrir Banners.',409)
 if(!Array.isArray(input.rows)||!input.rows.length||input.rows.length>16)return fail('Puedes tener hasta 16 banners.')
 const next={revision:crypto.randomUUID(),rows:[]},seen=new Set(),items=await inventory(db)
 const photo=input.upload?decodeProductPhoto(input.upload):null,photoId=crypto.randomUUID()
 if(input.upload&&!photo)return fail('Imagen inválida.')
 for(const row of input.rows){
  if(!row||!Number.isInteger(row.key)||row.key<0||row.key>15||seen.has(row.key)||typeof row.on!=='boolean')return fail()
  seen.add(row.key)
  const {key,on,id}=row
  if(typeof id!=='string'||(id&&!items.has(id))||(!id&&![0,7].includes(key)&&!row.photo&&key!==input.uploadKey))return fail('Elige un producto o una foto.')
  const clean={key,on,id}
  for(const [field,max] of [['tag',24],['title',18],['second',18],['label',22]]){
   const v=row[field]
   if(typeof v!=='string'||v.length>max||(!v.trim()&&['title','label'].includes(field)))return fail('Revisa los textos del banner.')
   clean[field]=v.trim()
  }
  if(photo&&key===input.uploadKey)clean.photo='/foto-producto/'+photoId
  else if(row.photo){
   if(row.photo!==current.rows?.find(r=>r.key===key)?.photo)return fail('Foto no válida.')
   clean.photo=row.photo
  }
  next.rows.push(clean)
 }
 if(!next.rows.some(r=>r.on)||Array.from({length:8},(_,i)=>i).some(i=>!seen.has(i)))return fail('Mantén al menos un banner activo y conserva los originales.')
 if(photo&&!seen.has(input.uploadKey))return fail()
 const save=db.prepare("INSERT INTO shop_settings(key,value) VALUES('banners',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE json_extract(shop_settings.value,'$.revision')=?").bind(JSON.stringify(next),current.revision)
 const statements=[save]
 if(photo)statements.push(db.prepare("INSERT INTO product_photos SELECT ?,? WHERE EXISTS(SELECT 1 FROM shop_settings WHERE key='banners' AND json_extract(value,'$.revision')=?)").bind(photoId,photo,next.revision))
 const [result]=await db.batch(statements)
 return result.meta.changes?json(next):fail('Los banners cambiaron. Vuelve a abrir Banners.',409)
}
async function getCampaign(db){
 const row=await db.prepare("SELECT value FROM shop_settings WHERE key='campaign'").first()
 return row?JSON.parse(row.value):{revision:''}
}
async function saveCampaign(db,a,items){
 const next={revision:crypto.randomUUID()}
 if(a.stop!==true){
  const {percent,start,end,all,ids}=a
  if(!Number.isInteger(percent)||percent<1||percent>99||!validDay(start)||!validDay(end)||end<start||end<campaignDay())return fail('Revisa las fechas y el porcentaje de descuento.')
  if(typeof all!=='boolean'||(!all&&(!Array.isArray(ids)||!ids.length||ids.length>items.size||ids.some(id=>!items.has(id)))))return fail('Elige los productos de la promoción.')
  Object.assign(next,{percent,start,end,all,ids:all?[]:[...new Set(ids)]})
 }
 const result=await db.prepare("INSERT INTO shop_settings(key,value) VALUES('campaign',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE json_extract(shop_settings.value,'$.revision')=?").bind(JSON.stringify(next),a.revision||'').run()
 return result.meta.changes?json(next):fail('La promoción cambió. Vuelve a abrirla para revisar los cambios.',409)
}
async function inventory(db){
 const items=new Map(catalog.map(x=>[x.id,{...x,stock:null,promo:null,rev:0}]))
 const {results}=await db.prepare('SELECT * FROM products').all()
 for(const x of results)items.set(x.id,{...items.get(x.id),...x})
 for(const item of items.values())item.barcode=item.barcode||catalogBarcodes[item.id]||null
 // Use the wider original view of the same product, keeping the other view in the gallery.
 for(const id of ['7361b63c-8b04-52cb-bbf7-6b8acf41ae41','a685972a-f8d4-5346-9279-e372e3335801','82ae2c72-b2f8-578c-91bc-2b8e2f23f2ae','649b0db6-1471-543c-9fc1-2553c1d13052']){
  const item=items.get(id),src='/foto/'+id
  if(item?.img===src&&item.extra?.includes(src+'-2')){
   item.img=src+'-2';item.extra=[src,...item.extra.filter(u=>u!==item.img)]
  }
 }
 // Preserve inventory and custom photos from D1. Move the old packshot to the end.
 for(const [id,{images}] of Object.entries(productViews)){
  const item=items.get(id)
  if(!item)continue
  const original='/foto/'+id
  if(item.img===original)item.img=images[0]
  item.extra=[...new Set([...images,...(item.extra||[]),original])].filter(src=>src!==item.img)
  if(item.n==='Best solo 4 azul')item.n='Beats Solo 4 azul'
  if(!item.brand){
   const host=new URL(productViews[id].page).hostname.replace(/^www\./,'')
   item.brand=({'adidas.com':'ADIDAS','nike.com':'NIKE','reebok.com':'REEBOK','missmouths.com':"MISS MOUTH’S"})[host]||(item.n.startsWith('Beats ')?'BEATS':'')
  }
 }
 const campaign=await getCampaign(db),today=campaignDay()
 if(campaign.start<=today&&campaign.end>=today){
  const ids=new Set(campaign.ids)
  for(const item of items.values())if(campaign.all||ids.has(item.id)){
   item.manualPromo=item.promo
   item.campaignPercent=campaign.percent
   item.promo=Math.min(item.promo??item.p,Math.max(1,Math.round(Math.round(item.p*100)*(100-campaign.percent)/100))/100)
  }
 }
 return items
}
const encodeText=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
async function storefront(db){
 const items=[...(await inventory(db)).values()].filter(x=>x.stock!==0).slice(0,8)
 const cards=items.map(x=>{
  const name=encodeText(x.n),src=encodeText(x.img)
  const fullSize=/^\/foto\/[a-zA-Z0-9_.-]+$/.test(x.img)?' srcset="'+src+' 1x, '+src+'?calidad=original 2x"':''
  return '<article class="tile"><div class="picture"><img fetchpriority="high" src="'+src+'"'+fullSize+' alt="'+name+'"></div><div class="info"><div class="item"><b>'+name+'</b>'+retailPrice(x.promo??x.p)+'</div></div></article>'
 }).join('')
 return page.replace('<!--first-products-->',()=>cards).replace('<!--seo-home-meta-->',seoHomeMeta)
}
const reportMoney=n=>'$'+Number(n||0).toFixed(2)
// 0 cliente, 1 propietaria, 2 equipo, 3 asistente, 4 derivación antigua, 5 solicitud expresa de atención personal.
const normalize=q=>q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
const shopWords=s=>normalize(s).replace(/(\d),(\d)/g,'$1.$2').replace(/[^a-z0-9.]+/g,' ').replace(/\.(?!\d)/g,' ').trim().split(/\s+/).filter(Boolean)
const shopStop=new Set(shopWords('yo mira oye disculpa buenas epa hola holaa buenas buenos dia dias tardes noches chamo chama vale pana por favor gracias busco buscando quiero necesito quisiera queria tienes tienen hay tendran me interesa estoy viendo conseguir tienen queda quedan disponible disponibles disponibilidad precio precio vale cuestan cuesta cuanto cuestan salen sale a como en de la las el los un una unas unos para mi del que estos estas este esta ese esa esos esas si son se estan ver saber dime pasar puedes mostrar muestran mandame foto link enlace comprar talla tallas numero us color modelo marca me gustaria y tambien algun alguna producto productos referencia ref existencia existencias stock averiguar mandar verlos mostrarme pasame ensename mandas envias les comprarlos venta venden vendes saldria saberlo alli ahi porfa aun zapatos zapato zapatillas tenis calzado'))
function assistantQuery(text){
 return [...new Set(shopWords(text).filter(x=>!shopStop.has(x)))].slice(0,12)
}
const isShopGreeting=text=>/^(?:hola+|epa|buenas|buenos|dia|dias|tardes|noches|chamo|chama|que tal|como estas|saludos|pana|de nuevo|hay alguien|tu encarguito|ai| )+$/.test(shopWords(text).join(' '))
function wantsPerson(text){
 const q=shopWords(text).join(' ')
 if(/\b(no quiero|no necesito|no me pases|no me comuniques|sin hablar|no hace falta|no deseo|no me conectes)\b/.test(q)&&!/(?:bot|robot|ia|ai) .*(?:humano|persona|asesor|agente)/.test(q))return false
 if(/\b(?:quiero|necesito|prefiero|busco) (?:(?:a|un|una|el|la|al|con) ){0,2}(?:agente|humano|humana|persona|especialista|asesora?|vendedora?|encargada|daniela|atencion humana|atencion personal)\b/.test(q))return true
 return /^(?:hola |epa |por favor )?(?:(?:un|una|el|la) )?(?:humano|humana|persona|asesora?|agente|especialista|vendedora?|encargada|daniela|atencion humana|atencion personal)(?: por favor| porfa)?$/.test(q)||
 /\b(?:hablar|conversar|chatear|comunicarme|contactar|comunica(?:me)?|comuniques|conecta(?:me)?|conectes|pasa(?:me)?|pases|atenderme|atienda|responda|atencion de|llama|mandame|puede atenderme|me atiende)\b(?: \w+){0,4} (?:humano|humana|persona|agente|especialista|asesora?|vendedora?|encargada|trabajadora|operador|operadora|daniela|equipo|alguien|personal)\b/.test(q)
}
async function shopAssistant(text,history,db){
 const q=shopWords(text).join(' ')
 const say=body=>({agent:3,body})
 if(/\b(estado de mi pedido|mi pedido|mis pedidos|pedido|pedidos|seguimiento|mi orden)\b/.test(q))return say('¿Quieres hacer un pedido o consultar uno que ya hiciste? Para comprar, agrega el producto a tu bolsa, elige retiro o delivery y selecciona cómo pagar. Si ya compraste, no compartas datos bancarios por aquí.')
 if(/\b(pague|transferi|comprobante|capture|captura)\b/.test(q))return say('Si ya pagaste, adjunta el comprobante en el paso de pago de tu compra. Desde este chat no puedo verificar depósitos. No compartas claves ni códigos bancarios.')
 if(/\b(pagos?|pagar|zelle|bolivares)\b/.test(q))return say('Abre «Mi carrito» y toca «Comprar y elegir pago». Ahí verás los métodos disponibles y los datos para pagar. ¿Prefieres bolívares o dólares?')
 if(/\b(devolucion|reembolso|reclamo|problema|queja|garantia|cambio)\b/.test(q))return say('Cuéntame qué pasó con el artículo. Para revisar una compra en particular, puedes tocar «Hablar con una especialista».')
 if(/^(gracias|muchas gracias|listo|ok|chevere|fino|perfecto|mil gracias|gracias vale)$/.test(q))return say('¡A la orden! Si te hace falta algo más, aquí estoy. 😊')
 if(/\b(direccion|ubicacion|ubicados|quedan ubicados|donde estan|donde queda la tienda|retirar|retiro)\b/.test(q))return say('Estamos en el C.C. Lameda, local 10, en Valera, Trujillo. Puedes elegir retiro en tienda al comprar.')
 if(/\b(delivery|domicilio)\b/.test(q))return say('¡Claro! En tu bolsa elige delivery a domicilio y marca tu ubicación para revisar el costo antes de confirmar. Si necesitas ayuda, toca «Hablar con una especialista».')
 if(/\b(envio|envios)\b/.test(q))return say('En tu bolsa puedes elegir retiro en el local o delivery a domicilio. ¿Buscas entrega en Valera o envío a otra ciudad?')
 if(/\b(horario|abren|cierran)\b/.test(q))return say('No tengo el horario confirmado. Estamos en el C.C. Lameda, local 10, en Valera. Si quieres confirmar antes de ir, toca «Hablar con una especialista».')
 if(/\b(descuentos?|ofertas?)\b/.test(q))return say('En el catálogo, abre «Destacados» y selecciona «En oferta». ¿Qué artículo quieres revisar?')
 const prev=history.find(m=>m.agent===0)
 const last=history.find(m=>m.agent===3)?.body||''
 const ref=text.match(/\b(?:TE-|ref[. :]+)([a-f0-9]{8,12})\b/i)?.[1]?.toLowerCase()
 let urlId=text.match(/\/producto\/([a-zA-Z0-9_-]{8,64})/)?.[1]
 const linked=[...last.matchAll(/\/producto\/([a-zA-Z0-9_-]{8,64})/g)].map(m=>m[1])
 if(!urlId&&!ref&&linked.length){
  const ordinal=q.match(/\b(primer[oa]?|segund[oa]|tercer[oa]?)\b/)?.[1]
  if(ordinal)urlId=linked[ordinal.startsWith('prim')?0:ordinal.startsWith('seg')?1:2]
  else if(linked.length===1&&/^(cuanto cuesta|precio|y el precio|esta disponible|hay disponible|pasame el link|quiero comprarlo|lo quiero|lo tienen|como lo compro)$/.test(q))urlId=linked[0]
 }
 let terms=assistantQuery(text)
 let shoes=/\b(zapatos?|zapatillas?|tenis|calzado)\b/.test(q)
 if(!ref&&!urlId&&!terms.length){
  if(shoes||/\b(talla|modelo|estos|estas|precio|cuanto|disponible)\b/.test(q)){
   if(last.includes('¿Qué modelo'))return say('Abre la ficha del artículo y toca «Consultar con Tu Encarguito AI». Así puedo identificarlo por su referencia.')
   return say('¡Claro! ¿Qué modelo buscas? Pásame el nombre o la referencia que aparece en la ficha'+(shoes?' de los zapatos':'')+' y, si la sabes, la talla. Ya te reviso.')
  }
  return say('¿Qué te gustaría saber? Puedo ayudarte a buscar un producto, revisar precios o explicarte cómo comprar.')
 }
 const products=await seoPublicProducts(db)
 const match=(p,keys)=>{const words=shopWords([p.n,p.brand,p.c].join(' '));return keys.every(k=>words.includes(k)||(k.length>4&&k.endsWith('s')&&words.includes(k.slice(0,-1))))}
 let hits
 if(ref||urlId)hits=products.filter(p=>urlId?p.id===urlId:p.id.replaceAll('-','').startsWith(ref))
 else{
  if(prev&&last.includes('¿Qué modelo')&&/zapato|tenis|calzado/.test(normalize(prev.body)))shoes=true
  if(prev&&last.includes('¿Qué talla')&&!/\b(busco|quiero otro|cambiar)\b/.test(q)){
   const previous=assistantQuery(prev.body).filter(x=>!/^\d/.test(x)||!terms.some(t=>/^\d/.test(t)))
   terms=[...new Set([...previous,...terms])]
   shoes=shoes||/zapato|tenis|calzado/.test(normalize(prev.body))
  }
  if(terms.every(k=>/^(\d+(\.\d+)?|xs|s|m|l|xl|xxl)$/.test(k))&&!shoes)return say('¿Qué modelo o marca buscas en esa talla?')
  hits=products.filter(p=>(!shoes||p.c==='Calzado')&&match(p,terms))
 }
 if(hits.length>1&&linked.length&&/^(en |talla |y en )/.test(q)){
  const specific=hits.filter(p=>linked.includes(p.id))
  if(specific.length)hits=specific
 }
 if(!hits.length)return say('No encontré esa combinación en el catálogo. ¿Me pasas otra referencia o probamos con la marca y la talla?')
 if(hits.length>3)return say('¡Chévere! Encontré '+hits.length+' opciones. ¿Qué talla, color o modelo prefieres? Así te paso el enlace que buscas.')
 const cards=hits.map(p=>p.n+' · $'+(p.promo??p.p).toFixed(2)+' · '+(p.stock===null?'Existencias por confirmar':'Disponible')+'\nhttps://www.tuencargito.com'+seoId(p.id)).join('\n\n')
 if(hits.every(p=>p.stock===null))return say('Mira lo que encontré en el catálogo.\n'+cards+'\n\nFalta confirmar las existencias.')
 return say((hits.length===1?'¡Aquí lo tienes!':'¡Mira estas opciones!')+'\n'+cards+'\n\nAbre la ficha para ver las fotos o agregarlo a tu bolsa.')
}


function reportPeriod(question,now){
 const today=new Date(now-14400000).toISOString().slice(0,10)
 const shift=n=>new Date(Date.parse(today+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)
 const dates=question.match(/\b\d{4}-\d{2}-\d{2}\b/g)||[]
 if(dates.length&&dates.every(d=>Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d)){const start=dates[0],end=dates[1]||start;return {start,end,label:start===end?start:start+' al '+end}}
 const month=question.match(/\b(\d{4})-(0[1-9]|1[0-2])\b/)
 if(month){const [year,m]=month.slice(1).map(Number);return {start:month[0]+'-01',end:new Date(Date.UTC(year,m,0)).toISOString().slice(0,10),label:month[0]}}
 const names=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre']
 const named=names.findIndex(n=>new RegExp('\\b'+n+'\\b').test(question))
 if(named>=0){const y=Number(question.match(/\b(20\d{2})\b/)?.[1]||today.slice(0,4));const m=String(named+1).padStart(2,'0');return {start:y+'-'+m+'-01',end:new Date(Date.UTC(y,named+1,0)).toISOString().slice(0,10),label:names[named]+' '+y}}
 if(/ayer/.test(question))return {start:shift(-1),end:shift(-1),label:'Ayer · '+shift(-1)}
 if(/semana/.test(question)){const offset=(new Date(today+'T00:00:00Z').getUTCDay()+6)%7;return {start:shift(-offset),end:today,label:'Esta semana · '+shift(-offset)+' al '+today}}
 if(/mes pasado|mes anterior/.test(question)){const d=new Date(today+'T00:00:00Z');d.setUTCDate(0);const end=d.toISOString().slice(0,10);return {start:end.slice(0,7)+'-01',end,label:'Mes pasado · '+end.slice(0,7)}}
 if(/mes|mensual/.test(question))return {start:today.slice(0,7)+'-01',end:today,label:'Este mes · '+today.slice(0,7)}
 return {start:today,end:today,label:'Hoy · '+today}
}
async function generateReport(question,room,db,rows,now){
 const q=normalize(question)
 const privateRoom=room==='owners'
 if(/cuentas? por cobrar|saldo (pendiente|por cobrar)|credito|abonos?/.test(q)){
  if(!privateRoom)return 'Los saldos financieros y abonos están disponibles en el grupo privado de Administración.'
  const x=(await rows("SELECT coalesce(sum(round(s.total*100)-(SELECT coalesce(sum(amount),0) FROM account_payments WHERE kind='sale' AND target=s.id)),0) AS balance FROM active_sales s WHERE method='Crédito'"))[0]
  const y=(await rows("SELECT coalesce(sum(e.total_cents-(SELECT coalesce(sum(amount),0) FROM account_payments WHERE kind='encargo' AND target=e.id)),0) AS balance FROM encargos e WHERE status<>'cancelled'"))[0]
  return 'Cuentas por cobrar actuales\n• Ventas a crédito: '+reportMoney(x.balance/100)+'\n• Pedidos por encargo: '+reportMoney(y.balance/100)+'\n• Saldo total: '+reportMoney((x.balance+y.balance)/100)
 }
 if(/encargo|pedidos/.test(q)){
  const status=await rows('SELECT status,count(*) AS qty FROM encargos GROUP BY status')
  const names={pending:'Pendientes',ordered:'Comprados',transit:'En tránsito',ready:'Listos',delivered:'Entregados',cancelled:'Cancelados'}
  return 'Pedidos por encargo actuales\n'+(status.length?status.map(x=>'• '+names[x.status]+': '+x.qty).join('\n'):'No hay encargos registrados.')
 }
 const finance=/\b(vent|vend|gananc|benefic|utilidad|cost|gast|ingreso|factur|rentab|saldo|cobr|pag|zelle|efectivo|bolivar|reporte|resumen|cierre|balance|contab|profit)/.test(q)
 const stock=/inventario|stock|existencia|agotado|productos disponibles|mercancia/.test(q)
 const pending=/mensaje|chat|atencion|pendiente|consulta/.test(q)
 const best=/mas vendid|top producto|ranking|mejor producto/.test(q)
 if(!privateRoom&&finance&&!best&&!stock&&!pending)return 'Los importes, las ventas totales, los costos y las ganancias se consultan en el grupo privado de Administración. Aquí puedo informar sobre inventario, productos más vendidos (unidades) y mensajes sin responder.'
 if(stock){
  const items=[...(await inventory(db)).values()]
  const low=items.filter(i=>i.stock>0&&i.stock<=3).sort((a,b)=>a.stock-b.stock)
  const zero=items.filter(i=>i.stock===0)
  const missing=items.filter(i=>i.stock==null).length
  return ['Informe de existencias actual','• Productos en catálogo: '+items.length,'• Con existencia confirmada: '+(items.length-zero.length-missing),'• Agotados: '+zero.length,'• Con 1 a 3 unidades: '+low.length,'• Existencia sin confirmar: '+missing,...(low.length?['','Prioridad de reposición:',...low.slice(0,8).map(i=>'• '+i.n+' — '+i.stock+' unidades')]:[]),'','Revisa el inventario antes de confirmar disponibilidad.'].join('\n')
 }
 if(pending&&(!finance||!privateRoom)){const inbox=(await rows('SELECT count(*) AS num FROM threads WHERE pending=1'))[0];return 'Atención al cliente ahora: '+inbox.num+' conversaciones pendientes de respuesta.'}
 const {start,end,label}=reportPeriod(q,now)
 if(start>end)return 'La fecha inicial debe ser anterior a la fecha final.'
 const period="substr(datetime(created,'-4 hours'),1,10) BETWEEN ? AND ?"
 if(best){
  const top=await rows("SELECT json_extract(j.value,'$.n') AS name,sum(CAST(json_extract(j.value,'$.q') AS INTEGER)) AS qty FROM active_sales s,json_each(s.items) j WHERE "+period+" GROUP BY 1 ORDER BY qty DESC,name LIMIT 5",start,end)
  return 'Productos más vendidos · '+label+'\n'+(top.length?top.map((x,i)=>(i+1)+'. '+x.name+' — '+x.qty+' unidades').join('\n'):'No se han registrado ventas en este período.')
 }
 if(finance&&privateRoom){
  const a=(await rows('SELECT count(*) AS qty,coalesce(sum(total),0) AS total,count(margin) AS known,coalesce(sum(margin),0) AS margin FROM active_sales WHERE '+period,start,end))[0]
  const e=(await rows('SELECT coalesce(sum(amount),0) AS expenses,count(*) AS qty FROM expenses WHERE day BETWEEN ? AND ?',start,end))[0]
  const methods=await rows('SELECT method,sum(amount) AS amount,count(*) AS qty FROM sale_payment_allocations WHERE '+period+' GROUP BY method ORDER BY amount DESC',start,end)
  const full=a.qty===a.known
  return ['Reporte financiero · '+label,'• Ventas registradas (contado y crédito): '+reportMoney(a.total)+' ('+a.qty+' operaciones)','• Costo de mercancía: '+(full?reportMoney(a.total-a.margin):'Pendiente'),'• Ganancia bruta: '+(full?reportMoney(a.margin):'Pendiente'),'• Gastos registrados: '+reportMoney(e.expenses),'• Ganancia neta: '+(full?reportMoney(a.margin-e.expenses):'Pendiente'),...(full?[]:['⚠ '+(a.qty-a.known)+' ventas sin costo registrado al vender. La ganancia parcial conocida es '+reportMoney(a.margin)+'.']),...(methods.length?['','Formas de venta (crédito no equivale a cobro):',...methods.map(x=>'• '+x.method+': '+reportMoney(x.amount)+' ('+x.qty+')')]:[]),'','Cifras del punto de venta y gastos registrados, en USD. No incluye operaciones fuera del sistema.'].join('\n')
 }
 return privateRoom?'Puedo consultar reportes de ventas, ganancias, gastos, formas de pago, productos más vendidos, inventario y mensajes pendientes. Escribe por ejemplo: «Reporte de hoy», «Ganancias este mes» o «Ventas 2026-12».':'Puedo consultar existencias, productos más vendidos por unidades y conversaciones pendientes. Escribe «Inventario», «Productos más vendidos del mes» o «Mensajes pendientes».'
}
const storeHandler={async fetch(request,env,ctx){
 const url=new URL(request.url), path=url.pathname, db=env.DB
 if(['GET','HEAD'].includes(request.method)){
  if(path==='/scanner.js')return env.ASSETS.fetch(new Request(url,{method:request.method}))
  if(/^\/foto-producto\/[a-f0-9-]{36}$/.test(path)){
   const row=await db.prepare('SELECT jpeg_base64 FROM product_photos WHERE id=?').bind(path.slice('/foto-producto/'.length)).first()
   return row?new Response(request.method==='HEAD'?null:Uint8Array.from(atob(row.jpeg_base64),char=>char.charCodeAt(0)),{headers:{'content-type':'image/jpeg','cache-control':'public,max-age=31536000,immutable','x-content-type-options':'nosniff'}}):fail('Foto no encontrada.',404)
  }
  if(path===SHARE_LOGO){
   const asset=await env.ASSETS.fetch(request)
   return new Response(asset.body,{status:asset.status,headers:{'content-type':'image/jpeg','cache-control':'public, max-age=86400'}})
  }
  if(path==='/admin-sw.js')return new Response((await env.ASSETS.fetch(request)).body,{headers:{'content-type':'text/javascript; charset=utf-8','cache-control':'no-cache','service-worker-allowed':'/'}})
  if(path==='/media/funko-82497.webp'||path==='/media/set-peluche.webp'||path==='/media/tommy-navy.webp'||/^\/media\/(solo4|runfalcon|welcome|tommy-navy)\.mp4$/.test(path))return env.ASSETS.fetch(request)
  if(path==='/manifest.webmanifest')return new Response(JSON.stringify({id:url.searchParams.has('admin')?'/admin':'/',name:url.searchParams.has('admin')?'Tu Encarguito Admin':'Tu Encarguito',short_name:url.searchParams.has('admin')?'Encarguito Admin':'Tu Encarguito',description:'Tu Encarguito USA · Valera',lang:'es-VE',start_url:url.searchParams.has('admin')?'/admin':'/',scope:'/',display:'standalone',background_color:'#f3f5f8',theme_color:'#f3f5f8',icons:[192,512].map(n=>({src:'/app-icon-'+n+'.png?v=2',sizes:n+'x'+n,type:'image/png',purpose:'any'}))}),{headers:{'content-type':'application/manifest+json;charset=utf-8','cache-control':'public,max-age=300'}})
  if(path==='/apple-touch-icon.png')return env.ASSETS.fetch(new Request(new URL('/app-icon-180.png',url),{method:request.method}))
  if(/^\/app-icon-(180|192|512)\.png$/.test(path))return env.ASSETS.fetch(new Request(url,{method:request.method}))
 }
 const seo=await seoRoute(request,env,url);if(seo)return seo
 const handled=await authRoutes(request,env,url);if(handled)return handled
 if(path===rutaBase||path.startsWith(rutaBase+'/'))return rutaConnector(request,db,path)
 const email=await getIdentity(request,env)
 const saleForDisplay=sale=>sale.seller&&normalizedEmail(sale.seller)===normalizedEmail(env.STORE_OWNER)?{...sale,seller:'Propietario'}:sale
 const owners=[env.STORE_OWNER,env.STORE_ADMIN].filter(Boolean).map(x=>x.trim().toLowerCase())
 const owner=!!email&&owners.includes(email)
 const role=owner?'owner':email&&!path.startsWith('/foto/')?(await db.prepare('SELECT role FROM staff WHERE email=?').bind(email).first())?.role||'':''
 const admin=['owner','manager','cashier'].includes(role),support=owner||role==='manager'
 if(path==='/api/admin-backup-codes'){
  if(!admin||request.method!=='POST'||request.headers.get('origin')!==url.origin||request.headers.get('content-type')!=='application/json')return fail('Acceso restringido.',403)
  return createBackupCodes(request,env,email)
 }
 if(path==='/api/ruta7-admin'){
  if(!owner)return fail('Acceso restringido.',403)
  if(request.method==='GET'||request.method==='POST'&&request.headers.get('origin')===url.origin&&request.headers.get('content-type')==='application/json')return rutaAdmin(request,db)
  return fail('Acceso restringido.',403)
 }
 if(path.startsWith('/api/admin-push/'))return adminPushRoute(request,env,url,role,email)
 if(path.startsWith('/api/operations/'))return storeOperations(request,env,url,{role,email,owner},ctx)
 if(path.startsWith('/api/shop/'))return commerceRoute(request,env,url,{owner,email},ctx)
 const visitor=request.headers.get('x-visitor')||''
 if(path.startsWith('/api/customer-push/'))return customerPushRoute(request,env,url,visitor)
 const hasKey=/^[a-f0-9-]{72}$/.test(visitor)
 const now=Date.now()
 const rows=async(s,...args)=>(await db.prepare(s).bind(...args).all()).results
 const allowedRoom=room=>admin&&(room==='team'||(owner&&room==='owners'))
 const roomMessages=async room=>json((await rows('SELECT id,sender,body,ts,bot FROM ai_messages WHERE room=? ORDER BY id DESC LIMIT 100',room)).reverse().map(({sender,...m})=>({...m,sender:m.bot?'Encarguito AI':owners.includes(sender)?'Daniela Avallone':sender.split('@')[0]})))
 const chatLog=async id=>json((await rows('SELECT id,agent,body,ts FROM messages WHERE thread=? ORDER BY id DESC LIMIT 150',id)).reverse())
 if(request.method==='GET'){
  if(path==='/api/ai'){
   const room=url.searchParams.get('room')
   if(!allowedRoom(room))return fail('Acceso restringido',403)
   return roomMessages(room)
  }
  if(path==='/api/encargos'&&support){
   const data=await rows("SELECT e.*,coalesce((SELECT sum(amount) FROM account_payments p WHERE p.kind='encargo' AND p.target=e.id),0) AS paid FROM encargos e ORDER BY created DESC LIMIT 300")
   return json(owner?data:data.map(({cost_cents,...safe})=>safe))
  }
  if(path==='/api/accounts'&&support){
   const sales=await rows("SELECT s.id,s.created,s.credit_due AS due,s.customer_json AS customer,round(s.total*100) AS total_cents,'sale' AS kind,coalesce((SELECT sum(amount) FROM account_payments p WHERE p.kind='sale' AND p.target=s.id),0) AS paid FROM active_sales s WHERE s.method='Crédito' ORDER BY s.credit_due")
   const orders=await rows("SELECT e.id,e.created,e.expected AS due,e.customer,e.phone,e.total_cents,'encargo' AS kind,coalesce((SELECT sum(amount) FROM account_payments p WHERE p.kind='encargo' AND p.target=e.id),0) AS paid FROM encargos e WHERE e.status<>'cancelled' ORDER BY e.expected")
   return json([...sales.map(x=>({...x,customer:JSON.parse(x.customer||'{}')})),...orders.map(x=>({...x,customer:{name:x.customer,phone:x.phone}}))])
  }
  if(path==='/api/account-payments'&&support){
   const kind=url.searchParams.get('kind'),id=url.searchParams.get('id')
   if(!['sale','encargo'].includes(kind)||!id)return fail()
   return json(await rows('SELECT id,amount,method,reference,created FROM account_payments WHERE kind=? AND target=? ORDER BY created DESC',kind,id))
  }
  if(path==='/api/bcv'){
   if(!admin)return fail('Acceso restringido',403)
   const quote=await bcvQuote()
   return quote?json(quote):fail('No se pudo confirmar la tasa BCV.',503)
  }
  if(path==='/api/customers'&&admin){
   const q=(url.searchParams.get('q')||'').trim().slice(0,100)
   return json(await rows("SELECT id,name,document,phone,address FROM customers WHERE instr(lower(name),lower(?))>0 OR instr(lower(document),lower(?))>0 OR instr(phone,?)>0 ORDER BY updated DESC LIMIT 25",q,q,q))
  }
  if(path==='/api/receipts'&&admin){
   const day=url.searchParams.get('day')||'',q=(url.searchParams.get('q')||'').trim().slice(0,100)
   const conditions=[],params=[]
   if(role==='cashier'){conditions.push('s.seller=?');params.push(email)}
   if(day){if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return fail('Fecha inválida.');conditions.push("substr(datetime(s.created,'-4 hours'),1,10)=?");params.push(day)}
   if(q){conditions.push("(instr(lower(s.id),lower(?))>0 OR instr(lower(coalesce(s.customer_json,'')),lower(?))>0 OR instr('TE-'||printf('%06d',r.number),upper(?))>0)");params.push(q,q,q)}
   const where=conditions.length?'WHERE '+conditions.join(' AND '):''
   return json(await rows('SELECT s.id,s.created,s.total,s.method,s.customer_json,r.number,EXISTS(SELECT 1 FROM sale_changes c WHERE c.sale_id=s.id AND c.action=\'void\') AS voided FROM sales s LEFT JOIN receipts r ON r.sale_id=s.id '+where+' ORDER BY s.created DESC LIMIT 100',...params))
  }
  if(path==='/api/cash-summary'&&admin){
   const day=url.searchParams.get('day')||new Date(now-14400000).toISOString().slice(0,10)
   if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return fail('Fecha inválida.')
   const filter="substr(datetime(created,'-4 hours'),1,10)=?"+(role==='cashier'?' AND seller=?':'')
   const sales=await rows("SELECT method,count(*) AS qty,sum(amount) AS amount FROM sale_payment_allocations WHERE method<>'Crédito' AND "+filter+" GROUP BY method",day,...(role==='cashier'?[email]:[]))
   const payments=await rows("SELECT method,count(*) AS qty,sum(amount)/100.0 AS amount FROM account_payments WHERE "+filter+" GROUP BY method",day,...(role==='cashier'?[email]:[]))
   const combined=new Map()
   for(const m of [...sales,...payments]){const old=combined.get(m.method)||{method:m.method,qty:0,amount:0};old.qty+=m.qty;old.amount+=m.amount;combined.set(m.method,old)}
   return json({day,scope:role==='cashier'?'Mis cobros':'Cobros de la tienda',methods:[...combined.values()].sort((a,b)=>b.amount-a.amount)})
  }
  if(path==='/api/receipt'&&admin){
   const id=url.searchParams.get('id')||''
   const row=await db.prepare('SELECT s.id,s.created,s.items,s.total,s.method,s.customer_json,s.payment_json,s.subtotal,s.discount,s.credit_due,r.number,s.seller FROM sales s LEFT JOIN receipts r ON r.sale_id=s.id WHERE s.id=?').bind(id).first()
   if(!row||role==='cashier'&&row.seller!==email)return fail('Comprobante no disponible.',404)
   const paid=row.method==='Crédito'?(await db.prepare("SELECT coalesce(sum(amount),0) AS paid FROM account_payments WHERE kind='sale' AND target=?").bind(id).first()).paid:null
   const audit=await rows('SELECT action,changed_at,reason FROM sale_changes WHERE sale_id=? ORDER BY changed_at DESC',id)
   return json({...row,voided:audit.some(x=>x.action==='void'),revision:audit.length,changes:owner?audit:undefined,credit_paid:paid,customer:row.customer_json?JSON.parse(row.customer_json):null,payment:row.payment_json?JSON.parse(row.payment_json):null,customer_json:undefined,payment_json:undefined,seller:undefined})
  }
  if(path==='/api/chat'){
   if(!hasKey)return fail('Inicia el chat.',403)
   const me=await db.prepare('SELECT id FROM threads WHERE secret=?').bind(visitor).first()
   return me?chatLog(me.id):json([])
  }
  if(path==='/api/inbox'&&support)return json(await rows('SELECT id,name,pending,updated,(SELECT agent FROM messages WHERE thread=threads.id ORDER BY id DESC LIMIT 1) AS lastAgent FROM threads ORDER BY pending DESC, updated DESC LIMIT 200'))
  if(path==='/api/thread'&&support)return chatLog(url.searchParams.get('id')||'')
  if(path==='/api/team'&&owner)return json([...owners.filter(x=>x!==normalizedEmail(env.STORE_OWNER)).map(email=>({email,role:'owner'})),...await rows('SELECT email,role FROM staff ORDER BY email')])
  if(path==='/api/accounting'&&owner){
   const from=url.searchParams.get('from')||'0001-01-01',to=url.searchParams.get('to')||'9999-12-31'
   const valid=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d
   if(!valid(from)||!valid(to)||from>to)return fail('Revisa las fechas del informe.')
   return json(await rows(`
    SELECT date(created,'-4 hours') day,'sales' category,count(*) qty,round(sum(total),2) amount,
      CASE WHEN count(margin)=count(*) THEN round(sum(margin),2) END profit,
      '' employee,'' label,'' period,'' method
    FROM active_sales WHERE date(created,'-4 hours') BETWEEN ? AND ? GROUP BY 1
    UNION ALL
    SELECT e.day,CASE WHEN p.id IS NULL THEN 'expense' ELSE 'staff' END,1,e.amount,NULL,
      p.employee,coalesce(p.kind,e.label),p.period,p.method
    FROM expenses e LEFT JOIN employee_payments p ON p.id=e.id
    WHERE e.day BETWEEN ? AND ? AND p.voided_at IS NULL
    ORDER BY day DESC,category`,from,to,from,to))
  }
  if(path==='/api/finance'&&owner){
   const month=url.searchParams.get('month')||''
   if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return fail()
   const data=await rows("SELECT substr(datetime(created,'-4 hours'),1,10) AS day,count(*) AS qty,sum(total) AS amount,sum(margin) AS profit,count(margin) AS known FROM active_sales WHERE strftime('%Y-%m',created,'-4 hours')=? GROUP BY day ORDER BY day",month)
   const methods=await rows("SELECT method,count(*) AS qty,sum(amount) AS amount FROM sale_payment_allocations WHERE strftime('%Y-%m',created,'-4 hours')=? GROUP BY method ORDER BY amount DESC",month)
   const expenses=await rows("SELECT * FROM expenses WHERE substr(day,1,7)=? ORDER BY day DESC,id",month)
   const sales=await rows("SELECT id,created,total,method,seller,margin,items FROM active_sales WHERE strftime('%Y-%m',created,'-4 hours')=? ORDER BY created DESC LIMIT 100",month)
   const payroll=await rows("SELECT id,employee,kind,day,period,amount,method,reference,voided_at,void_reason FROM employee_payments WHERE substr(day,1,7)=? ORDER BY day DESC,created_at DESC",month)
   return json({days:data,methods,expenses,sales:sales.map(saleForDisplay),payroll})
  }
  if(path==='/api/report'&&owner){
   const period=url.searchParams.get('month')||''
   if(!/^\d{4}-\d{2}$/.test(period))return fail()
   return json(await rows("SELECT substr(datetime(created,'-4 hours'),1,10) AS day, count(*) AS qty, sum(total) AS amount, sum(margin) AS profit, count(margin) AS known FROM active_sales WHERE strftime('%Y-%m',created,'-4 hours')=? GROUP BY day ORDER BY day DESC",period))
  }
  if(path.startsWith('/foto/')){
   const key=path.slice(6)
   if(!/^[a-zA-Z0-9_.-]+$/.test(key))return fail('Imagen no encontrada',404)
   if(url.searchParams.get('calidad')==='original'){
    const original=await env.ASSETS.fetch(new Request(new URL('/foto-original/'+key+'.webp',url)))
    if(original.ok)return original
   }
   return env.ASSETS.fetch(new Request(new URL('/foto/'+key+'.webp',url),{method:'GET'}))
  }
  if(path==='/admin'&&!email)return Response.redirect(new URL('/login',url),302)
  if(path==='/admin'&&!admin)return new Response('Acceso reservado al equipo. Inicia sesión con el correo registrado por la tienda.',{status:403})
  if(path==='/'||path==='/admin')return new Response(path==='/'?await storefront(db).catch(()=>page.replace('<!--seo-home-meta-->',seoHomeMeta)):page.replace(/<!--store-intro-->[\s\S]*?<!--end-store-intro-->/,'').replace('name="apple-mobile-web-app-title" content="Tu Encarguito"', 'name="apple-mobile-web-app-title" content="Encarguito Admin"').replace('/manifest.webmanifest','/manifest.webmanifest?admin=1').replace('<!--seo-home-meta-->','<title>Administración · Tu Encarguito USA</title><meta name="robots" content="noindex,nofollow">'),{headers:{'content-type':'text/html;charset=utf-8','cache-control':'private,no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff',"content-security-policy":"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' https: data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'"}})
  if(path==='/api/catalog'){
   const banners=await bannerConfig(db)
   const {version:baseVersion}=await db.prepare("SELECT version||'-'||coalesce((SELECT json_extract(value,'$.revision') FROM shop_settings WHERE key='campaign'),'')||'-'||? AS version FROM catalog_version WHERE id=1").bind(campaignDay()).first()
   const version=baseVersion+'-photos'+Object.keys(productViews).length+(banners.revision?'-'+banners.revision:'')
   if(url.searchParams.get('since')===String(version))return json({version})
   const items=[...(await inventory(db)).values()]
   return json({version,banners:banners.rows?.filter(r=>r.on),admin,role:role||'',items:owner?items:items.map(({cost,rev,stock,barcode,...x})=>admin?{...x,rev,stock,barcode}:{...x,stock:stock===null?null:Math.min(stock,1)})})
  }
  if(path==='/api/banners'&&owner)return json(await bannerConfig(db))
  if(path==='/api/campaign'&&owner)return json(await getCampaign(db))
  if(path==='/api/sales'&&owner)return json((await db.prepare('SELECT * FROM active_sales ORDER BY created DESC LIMIT 100').all()).results.map(saleForDisplay))
  return fail('No encontrado',404)
 }
 if(request.method!=='POST'||request.headers.get('origin')!==url.origin||request.headers.get('content-type')!=='application/json')return fail('Acceso restringido',403)
 if(path==='/api/product'&&Number(request.headers.get('content-length'))>655000)return fail('La foto ocupa demasiado. Elige una imagen más pequeña.',413)
 const a=await request.json().catch(()=>null)
 if(!a)return fail()
 if(path==='/api/banners')return owner?saveBanners(db,a):fail('Acceso restringido',403)
 if(path==='/api/chat'||path==='/api/reply'){
  const agent=path==='/api/reply'
  if(agent?!support:!hasKey)return fail('Acceso restringido',403)
  if(typeof a.body!=='string'||!a.body.trim()||a.body.length>1000)return fail()
  let t=agent?await db.prepare('SELECT id,secret FROM threads WHERE id=?').bind(a.id||'').first():await db.prepare('SELECT id FROM threads WHERE secret=?').bind(visitor).first()
  const newThread=!t
  if(!t&&agent)return fail()
  const batch=[]
  if(!t){
   const name=typeof a.name==='string'?a.name.trim().slice(0,50):''
   if(!name)return fail('Indica tu nombre.')
   t={id:crypto.randomUUID()}
   batch.push(db.prepare('INSERT INTO threads VALUES(?,?,?,?,?)').bind(t.id,visitor,name,1,now))
  }
  if(!agent&&(await db.prepare('SELECT count(*) AS n FROM messages WHERE thread=? AND agent=0 AND ts>?').bind(t.id,now-60000).first()).n>=15)return fail('Espera un minuto para enviar más mensajes.',429)
  const history=agent||newThread?[]:await rows('SELECT id,agent,body,ts FROM messages WHERE thread=? ORDER BY id DESC LIMIT 8',t.id)
  const takeover=agent||newThread?null:await db.prepare('SELECT agent,ts FROM messages WHERE thread=? AND agent IN (1,2,5) ORDER BY id DESC LIMIT 1').bind(t.id).first()
  const withStaff=!!takeover&&(takeover.agent===5||now-takeover.ts<1800000)
  let answer=null
  if(!agent&&wantsPerson(a.body)){
   answer=takeover?.agent===5?{agent:3,body:'Ya envié el aviso. Te responderán por aquí en cuanto estén disponibles.'}:{agent:5,body:'¡Dale! Ya te comunico con un agente del equipo. Te responderá por aquí en cuanto esté disponible.'}
  }else if(!agent&&isShopGreeting(a.body)){
   answer={agent:3,body:'¡Hola, hola! 👋 Te saluda Tu Encarguito AI. ¿En qué te puedo ayudar?'}
  }else if(!agent&&!withStaff){
   try{answer=await shopAssistant(a.body.trim(),history.filter(m=>now-m.ts<1800000),db)}catch{answer={agent:3,body:'No pude consultar el catálogo en este momento. ¿Probamos otra vez con el nombre del producto?'}}
  }
  batch.push(db.prepare('INSERT INTO messages (thread,agent,body,ts) VALUES(?,?,?,?)').bind(t.id,agent?(owner?1:2):0,a.body.trim(),now))
  // If a staff reply arrived while searching, leave the new question for staff.
  if(answer)batch.push(db.prepare('INSERT INTO messages(thread,agent,body,ts) SELECT ?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM messages WHERE thread=? AND id>? AND agent IN (1,2,5))').bind(t.id,answer.agent,answer.body,now,t.id,history[0]?.id||0))
  if(withStaff)batch.push(db.prepare('UPDATE threads SET pending=1,updated=? WHERE id=?').bind(now,t.id))
  else batch.push(db.prepare('UPDATE threads SET pending=CASE WHEN (SELECT agent FROM messages WHERE thread=? ORDER BY id DESC LIMIT 1) IN (0,4,5) THEN 1 ELSE 0 END,updated=? WHERE id=?').bind(t.id,now,t.id))
  await db.batch(batch)
  if(agent)queueCustomerReply(ctx,env,t.secret)
  else if(answer?.agent===5)queueAdminPush(ctx,env,'handoff')
  else if(withStaff&&!answer)queueAdminPush(ctx,env,'message')
  return chatLog(t.id)
 }
 if(!admin)return fail('Acceso restringido',403)
 if(path==='/api/sale-correction')return owner?correctSale(db,a,email):fail('Acceso restringido',403)
 if(path==='/api/customer'&&support){
  const names=['name','document','phone','address']
  if(names.some(k=>typeof a[k]!=='string'||a[k].length>(k==='address'?250:120))||!a.name.trim()||!(a.document.trim()||a.phone.trim()))return fail('Indica nombre y cédula o teléfono.')
  const id=a.id||crypto.randomUUID(),stamp=new Date(now).toISOString()
  if(a.id){const r=await db.prepare('UPDATE customers SET name=?,document=?,phone=?,address=?,updated=? WHERE id=?').bind(a.name.trim(),a.document.trim(),a.phone.trim(),a.address.trim(),stamp,id).run();if(!r.meta.changes)return fail('Cliente no encontrado.',404)}
  else await db.prepare('INSERT INTO customers VALUES(?,?,?,?,?,?)').bind(id,a.name.trim(),a.document.trim(),a.phone.trim(),a.address.trim(),stamp).run()
  return json({id})
 }
 if(path==='/api/invite'&&owner){
   const who=normalizedEmail(a.email)
   if(!who||who===normalizedEmail(env.STORE_OWNER))return fail('Selecciona otro miembro del equipo.')
   try{return json(await makeInvite(env,who,url.origin))}catch(e){return fail(e.message)}
 }
 if(path==='/api/encargos'&&support){
  const fields=['customer','phone','items','platform','reference','status','expected','note']
  if(fields.some(k=>typeof a[k]!=='string'||a[k].length>(k==='items'||k==='note'?2000:150))||!a.customer.trim()||!a.items.trim()||!a.platform.trim()||!orderStates.includes(a.status)||a.expected&&!validDay(a.expected)||!validPrice(a.total))return fail('Revisa los datos y el precio del pedido.')
  if(owner&&a.cost!=null&&!(a.cost===0||validPrice(a.cost)))return fail('Costo inválido.')
  const total=Math.round(a.total*100),id=a.id||crypto.randomUUID()
  if(a.id){
   const paid=await db.prepare("SELECT coalesce(sum(amount),0) AS paid FROM account_payments WHERE kind='encargo' AND target=?").bind(id).first()
   if(total<paid.paid||a.status==='cancelled'&&paid.paid>0)return fail('El total no puede ser menor a los abonos. Un pedido con abonos requiere resolver la devolución antes de cancelarlo.')
   const previous=await db.prepare('SELECT cost_cents,rev FROM encargos WHERE id=?').bind(id).first()
   if(!previous||previous.rev!==a.rev)return fail('Actualiza el pedido.',409)
   const cost=owner?(a.cost==null?null:Math.round(a.cost*100)):previous.cost_cents
   const result=await db.prepare("UPDATE encargos SET customer=?,phone=?,items=?,platform=?,reference=?,total_cents=?,cost_cents=?,status=?,expected=?,note=?,rev=rev+1 WHERE id=? AND rev=? AND ? >= (SELECT coalesce(sum(amount),0) FROM account_payments WHERE kind='encargo' AND target=?) AND (?<>'cancelled' OR 0=(SELECT coalesce(sum(amount),0) FROM account_payments WHERE kind='encargo' AND target=?))").bind(a.customer.trim(),a.phone.trim(),a.items.trim(),a.platform.trim(),a.reference.trim(),total,cost,a.status,a.expected,a.note.trim(),id,a.rev,total,id,a.status,id).run()
   if(!result.meta.changes)return fail('El pedido cambió. Actualiza antes de guardar.',409)
  }else{
   await db.prepare('INSERT INTO encargos (id,customer,phone,items,platform,reference,total_cents,cost_cents,status,expected,note,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,a.customer.trim(),a.phone.trim(),a.items.trim(),a.platform.trim(),a.reference.trim(),total,owner&&a.cost!=null?Math.round(a.cost*100):null,a.status,a.expected,a.note.trim(),new Date(now).toISOString()).run()
  }
  return json({id})
 }
 if(path==='/api/account-payment'&&support){
  if(!['sale','encargo'].includes(a.kind)||!validPrice(a.amount)||!paymentMethods.includes(a.method)||typeof a.id!=='string'||!a.id||typeof a.reference!=='string'||a.reference.length>100||!/^[-a-f0-9]{36}$/.test(a.key||''))return fail('Revisa el abono.')
  const exists=await db.prepare('SELECT id,target,kind FROM account_payments WHERE id=?').bind(a.key).first()
  if(exists)return exists.target===a.id&&exists.kind===a.kind?json({ok:true}):fail('Abono no válido.')
  const cents=Math.round(a.amount*100)
  const source=a.kind==='sale'?"SELECT round(total*100) AS total FROM active_sales WHERE id=? AND method='Crédito'":"SELECT total_cents AS total FROM encargos WHERE id=? AND status<>'cancelled'"
  const result=await db.prepare("INSERT INTO account_payments (id,kind,target,amount,method,reference,created,seller) SELECT ?,?,?,?,?,?,?,? WHERE ? <= ((SELECT total FROM ("+source+")) - (SELECT coalesce(sum(amount),0) FROM account_payments WHERE kind=? AND target=?))").bind(a.key,a.kind,a.id,cents,a.method,a.reference.trim(),new Date(now).toISOString(),email,cents,a.id,a.kind,a.id).run()
  if(!result.meta.changes)return fail('El abono excede el saldo o la cuenta no está disponible.')
  return json({ok:true})
 }
 if(path==='/api/ai'){
  if(!allowedRoom(a.room))return fail('Acceso restringido',403)
  if(typeof a.body!=='string'||!a.body.trim()||a.body.length>500||typeof a.ask!=='boolean')return fail('Escribe una consulta de hasta 500 caracteres.')
  if((await db.prepare('SELECT count(*) AS n FROM ai_messages WHERE sender=? AND ts>?').bind(email,now-60000).first()).n>=12)return fail('Espera un minuto antes de enviar más mensajes.',429)
  const body=a.body.trim(),answer=a.ask?await generateReport(body,a.room,db,rows,now):null
  const inserts=[db.prepare('INSERT INTO ai_messages (room,sender,body,ts,bot) VALUES (?,?,?,?,0)').bind(a.room,email,body,now)]
  if(answer)inserts.push(db.prepare('INSERT INTO ai_messages (room,sender,body,ts,bot) VALUES (?,?,?,?,1)').bind(a.room,'assistant',answer,now))
  await db.batch(inserts)
  return roomMessages(a.room)
 }
 if(path==='/api/team'&&owner){
  const who=String(a.email||'').trim().toLowerCase()
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(who)||who.length>180||owners.includes(who))return fail('Indica otro correo válido.')
  if(a.role==='remove')await db.batch([db.prepare('DELETE FROM staff WHERE email=?').bind(who),db.prepare('DELETE FROM auth_sessions WHERE email=?').bind(who),db.prepare('DELETE FROM auth_invites WHERE email=?').bind(who),db.prepare('DELETE FROM auth_backup_codes WHERE email=?').bind(who),db.prepare('DELETE FROM auth_accounts WHERE email=?').bind(who)])
  else if(['manager','cashier'].includes(a.role))await db.prepare('INSERT INTO staff VALUES(?,?) ON CONFLICT(email) DO UPDATE SET role=excluded.role').bind(who,a.role).run()
  else return fail()
  return json({ok:true})
 }
 if(path==='/api/employee-payment'&&owner){
  const {id,day,period,amount,kind,method}=a
  const employee=typeof a.employee==='string'?a.employee.trim():''
  const reference=typeof a.reference==='string'?a.reference.trim():''
  if(typeof id!=='string'||!(/^[a-f0-9-]{36}$/i.test(id))||!employee||employee.length>80||!validDay(day)||day>campaignDay()||typeof period!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)||!validPrice(amount)||!['Sueldo','Adelanto','Bono','Comisión','Otro'].includes(kind)||!paymentMethods.includes(method)||reference.length>120)return fail('Completa los datos del pago y revisa la fecha y el monto.')
  const old=await db.prepare('SELECT * FROM employee_payments WHERE id=?').bind(id).first()
  if(old){
   if(old.employee!==employee||old.day!==day||old.period!==period||old.amount!==amount||old.kind!==kind||old.method!==method||old.reference!==reference)return fail('El registro ya existe con otros datos.',409)
   return json({ok:true})
  }
  await db.batch([
   db.prepare('INSERT OR IGNORE INTO employee_payments(id,employee,kind,day,period,amount,method,reference,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,employee,kind,day,period,amount,method,reference,email,new Date().toISOString()),
   db.prepare("INSERT OR IGNORE INTO expenses(id,day,label,amount) SELECT id,day,'Personal · '||kind||' · '||employee,amount FROM employee_payments WHERE id=? AND voided_at IS NULL").bind(id)
  ])
  return json({ok:true})
 }
 if(path==='/api/employee-payment-void'&&owner){
  const reason=typeof a.reason==='string'?a.reason.trim():''
  if(typeof a.id!=='string'||!(/^[a-f0-9-]{36}$/i.test(a.id))||!reason||reason.length>200)return fail('Indica el motivo de la anulación.')
  const old=await db.prepare('SELECT voided_at FROM employee_payments WHERE id=?').bind(a.id).first()
  if(!old)return fail('Pago no encontrado.',404)
  await db.batch([
   db.prepare('UPDATE employee_payments SET voided_at=?,voided_by=?,void_reason=? WHERE id=? AND voided_at IS NULL').bind(new Date().toISOString(),email,reason,a.id),
   db.prepare('DELETE FROM expenses WHERE id=? AND EXISTS(SELECT 1 FROM employee_payments WHERE id=? AND voided_at IS NOT NULL)').bind(a.id,a.id)
  ])
  return json({ok:true})
 }
 if(path==='/api/expense'&&owner){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(a.day)||!Number.isFinite(Date.parse(a.day))||new Date(a.day).toISOString().slice(0,10)!==a.day||typeof a.label!=='string'||!a.label.trim()||a.label.length>100||!validPrice(a.amount))return fail()
  await db.prepare('INSERT INTO expenses VALUES(?,?,?,?)').bind(crypto.randomUUID(),a.day,a.label.trim(),a.amount).run()
  return json({ok:true})
 }
 if(!owner&&!(['/api/stock','/api/barcode'].includes(path)&&support)&&path!=='/api/sale')return fail('Acceso restringido',403)
 const items=await inventory(db)
 if(path==='/api/campaign'&&owner)return saveCampaign(db,a,items)
 if(path==='/api/barcode'){
  const item=items.get(a.id),barcode=barcodeKey(a.barcode)
  if(!item||!/^[A-Z0-9._-]{3,64}$/.test(barcode))return fail('Elige un producto y revisa el código.')
  if([...items.values()].some(other=>other.id!==item.id&&barcodeKey(other.barcode)===barcode))return fail('El código pertenece a otro producto.',409)
  if(item.barcode&&barcodeKey(item.barcode)!==barcode)return fail('El producto ya tiene un código. Edítalo en Inventario si hace falta corregirlo.',409)
  const result=await db.prepare('INSERT INTO products (id,n,c,p,img,stock,promo,rev,cost,barcode) VALUES(?,?,?,?,?,?,?,1,?,?) ON CONFLICT(id) DO UPDATE SET barcode=excluded.barcode,rev=products.rev+1 WHERE products.rev=?').bind(item.id,item.n,item.c,item.p,item.img,item.stock,item.campaignPercent?item.manualPromo:item.promo,item.cost??null,barcode,item.rev).run()
  return result.meta.changes?json({barcode}):fail('El catálogo cambió. Actualiza y vuelve a escanear.',409)
 }
 if(path==='/api/stock'){
  const x=items.get(a.id)
  if(!x||x.rev!==a.rev||!Number.isInteger(a.stock)||a.stock<0||a.stock>100000)return fail('Revisa las existencias y actualiza la página.')
  const r=await db.prepare('INSERT INTO products (id,n,c,p,img,stock,promo,rev) VALUES(?,?,?,?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET stock=excluded.stock,rev=products.rev+1 WHERE products.rev=?').bind(x.id,x.n,x.c,x.p,x.img,a.stock,x.campaignPercent?x.manualPromo:x.promo,x.rev).run()
  return r.meta.changes?json({ok:true}):fail('Actualiza la página.',409)
 }
 if(path==='/api/product'){
  if(a.cost!=null&&a.cost!==0&&!validPrice(a.cost))return fail()

  const old=items.get(a.id)
  if((a.id&&!old)||(old&&old.rev!==a.rev))return fail('El catálogo cambió. Actualiza la página.',409)
  if(typeof a.n!=='string'||!a.n.trim()||a.n.length>120||!categories.includes(a.c)||!validPrice(a.p)||!(a.promo===null||validPrice(a.promo)&&a.promo<a.p)||!(a.stock===null||Number.isInteger(a.stock)&&a.stock>=0&&a.stock<=100000))return fail()
  const photo=a.photo?decodeProductPhoto(a.photo):null
  if(a.photo&&!photo)return fail('No se pudo leer la foto o supera el tamaño permitido.')
  const photoId=photo?crypto.randomUUID():null
  const image=photoId?'/foto-producto/'+photoId:String(a.img||'').trim()
  if(!photo&&(image.length>1500||!(old&&image===old.img||/^https:\/\/[^\s]+$/i.test(image)&&URL.canParse(image))))return fail('Toma o elige una foto, o agrega un enlace HTTPS.')
  const id=old?.id||crypto.randomUUID()
  const barcode=a.barcode===undefined?old?.barcode||null:barcodeKey(a.barcode)||null
  if(barcode&&!/^[a-z0-9._-]{3,64}$/i.test(barcode))return fail('Revisa el código de barras.')
  if(barcode&&[...items.values()].some(item=>item.id!==id&&barcodeKey(item.barcode)===barcode))return fail('Ese código ya está asignado.',409)
  const saveProduct=db.prepare('INSERT INTO products (id,n,c,p,img,stock,promo,rev,cost,barcode) VALUES(?,?,?,?,?,?,?,1,?,?) ON CONFLICT(id) DO UPDATE SET barcode=excluded.barcode,cost=excluded.cost,n=excluded.n,c=excluded.c,p=excluded.p,img=excluded.img,stock=excluded.stock,promo=excluded.promo,rev=products.rev+1 WHERE products.rev=?').bind(id,a.n.trim(),a.c,a.p,image,a.stock,a.promo,a.cost??null,barcode,old?.rev||0)
  if(!photo){
   const result=await saveProduct.run()
   return result.meta.changes?json({id}):fail('Actualiza el catálogo.',409)
  }
  await db.batch([saveProduct,db.prepare('INSERT INTO product_photos SELECT ?,? WHERE EXISTS(SELECT 1 FROM products WHERE id=? AND img=?)').bind(photoId,photo,id,image)])
  const saved=await db.prepare('SELECT 1 AS ok FROM product_photos WHERE id=?').bind(photoId).first()
  return saved?json({id}):fail('Actualiza el catálogo.',409)
 }
 if(path==='/api/sale'){
  if(!/^[0-9a-f-]{36}$/.test(a.id)||!([...paymentMethods,'Crédito']).includes(a.method)||!Array.isArray(a.lines)||!a.lines.length||a.lines.length>35)return fail()
  const existing=await db.prepare('SELECT id,seller FROM sales WHERE id=?').bind(a.id).first()
  if(existing)return existing.seller===email||support?json({id:a.id}):fail('Acceso restringido',403)
  const discount=a.discount??0
  if(!Number.isFinite(discount)||discount<0||discount>90||!owner&&discount!==0)return fail('Descuento no autorizado.')
  let customer=null
  if(a.customer){
   const c=a.customer
   if(typeof c!=='object'||['name','document','phone','address'].some(k=>typeof (c[k]??'')!=='string'||(c[k]||'').length>(k==='address'?250:120)))return fail('Revisa los datos del cliente.')
   if(c.id){
    customer=await db.prepare('SELECT id,name,document,phone,address FROM customers WHERE id=?').bind(c.id).first()
    if(!customer)return fail('Cliente no encontrado.')
   }else{
    customer={name:(c.name||'').trim(),document:(c.document||'').trim(),phone:(c.phone||'').trim(),address:(c.address||'').trim()}
    if(Object.values(customer).some(Boolean)&&!customer.name)return fail('Indica el nombre del cliente.')
    if(!customer.name)customer=null
   }
  }
  let margin=0,known=true,total=0,lines=[],batch=[],seen=new Set()
  for(const l of a.lines){
   const x=items.get(l.id),q=l.q
   if(!x||seen.has(l.id)||!Number.isInteger(q)||q<1||q>99||x.rev!==l.rev||x.stock!==null&&q>x.stock)return fail('Revisa las cantidades o actualiza el catálogo.',409)
   seen.add(l.id)
   const price=x.promo??x.p
   if(l.price!=null&&l.price!==price)return fail('Cambió el precio. Actualiza el catálogo antes de cobrar.',409)
   if(x.cost==null)known=false;else margin+=(Math.round(price*100)-Math.round(x.cost*100))*q
   total+=Math.round(price*100)*q
   lines.push({id:x.id,n:x.n,q,price,stockDebited:x.stock!==null})
   if(x.stock!==null)batch.push(db.prepare('UPDATE products SET stock=CASE WHEN rev=? THEN stock-? ELSE -1 END,rev=rev+1 WHERE id=?').bind(x.rev,q,x.id))
  }
  const subtotal=total,discountCents=Math.round(total*discount/100)
  total-=discountCents; margin-=discountCents
  const credit=a.method==='Crédito'
  let creditDue=null,initial=0,initialMethod=''
  if(credit){
   if(!customer?.name||!(customer.document||customer.id)||!validDay(a.credit?.due))return fail('Selecciona un cliente guardado o indica su nombre, cédula o RIF y el vencimiento.')
   creditDue=a.credit.due;initial=a.credit.initial??0;initialMethod=a.credit.method||''
   if(!Number.isFinite(initial)||initial<0||Math.round(initial*100)>total||Math.abs(initial*100-Math.round(initial*100))>.001||initial>0&&!paymentMethods.includes(initialMethod))return fail('Verifica el abono inicial.')
  }
  const p=credit?{}:a.payment||{},rate=p.rate==null?null:Number(p.rate),reference=typeof p.reference==='string'?p.reference.trim().slice(0,100):''
  const currency=p.currency==='VES'?'VES':'USD'
  if((currency==='VES'||rate!=null)&&(!Number.isFinite(rate)||rate<=0||rate>1e9))return fail('Indica una tasa de cambio válida.')
  if((['Pago móvil','Efectivo Bs'].includes(a.method)&&currency!=='VES'||['Zelle','Efectivo USD'].includes(a.method)&&currency!=='USD')&&a.payment)return fail('Selecciona bolívares para este método.')
  let rateInfo={}
  if(currency==='VES'){
   rateInfo={rateSource:'manual'}
   if(p.rateSource==='bcv'){
    const quote=await bcvQuote()
    if(!quote)return fail('No se pudo confirmar la tasa BCV. Actualiza la tasa o introdúcela manualmente.',503)
    if(rate!==quote.rate||p.rateDate!==quote.date)return fail('La tasa BCV cambió. Actualízala y revisa el total antes de cobrar.',409)
    rateInfo={rateSource:'bcv',rateDate:quote.date,rateProvider:quote.source}
   }
  }
  const due=currency==='VES'?Math.round(total*rate)/100:total/100
  const cash=a.method.startsWith('Efectivo')
  const received=p.received==null?due:Number(p.received)
  if(cash&&(!Number.isFinite(received)||received<due||received>1e12||Math.abs(received*100-Math.round(received*100))>.001))return fail('El efectivo recibido debe cubrir el total.')
  const payment={currency,rate,...rateInfo,reference,store:await storeProfile(db),received:cash?received:null,change:cash?Math.round((received-due)*100)/100:null,amount:due}
  const loyaltyEmail=normalizedEmail(a.loyaltyEmail)
  if(loyaltyEmail){
   if(!shopEmail(loyaltyEmail)||!await db.prepare('SELECT 1 FROM shop_customers WHERE email=?').bind(loyaltyEmail).first()){
    return fail('Revisa el correo de fidelidad. El cliente debe estar registrado en la tienda.')
   }
   payment.loyaltyEmail=loyaltyEmail
  }
  if(customer&&!customer.id&&(customer.document||customer.phone)){
   const knownCustomer=await db.prepare("SELECT id FROM customers WHERE (document<>'' AND document=?) OR (phone<>'' AND phone=?) LIMIT 1").bind(customer.document,customer.phone).first()
   customer.id=knownCustomer?.id||crypto.randomUUID()
   if(!knownCustomer)batch.push(db.prepare('INSERT INTO customers VALUES(?,?,?,?,?,?)').bind(customer.id,customer.name,customer.document,customer.phone,customer.address,new Date().toISOString()))
  }
  batch.push(db.prepare('INSERT INTO sales (id,created,items,total,method,seller,margin,customer_json,payment_json,subtotal,discount,credit_due) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(a.id,new Date().toISOString(),JSON.stringify(lines),total/100,a.method,email,known?margin/100:null,customer?JSON.stringify(customer):null,JSON.stringify(payment),subtotal/100,discountCents/100,creditDue))
  batch.push(db.prepare('INSERT INTO receipts(sale_id) VALUES(?)').bind(a.id))
  if(credit&&initial>0)batch.push(db.prepare('INSERT INTO account_payments VALUES(?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),'sale',a.id,Math.round(initial*100),initialMethod,typeof a.credit.reference==='string'?a.credit.reference.slice(0,100):'',new Date(now).toISOString(),email))
  try{await db.batch(batch)}catch{return fail('No se pudo registrar. Verifica el historial y las existencias.',409)}
  return json({id:a.id})
 }
 return fail('No encontrado',404)
}}

// Only public storefront pages and photos on the official domain may be indexed.
export default {async fetch(request,env,ctx){
 const url=new URL(request.url),path=url.pathname
 // Keep every public entry point on the same HTTPS origin.
 if(url.hostname==='tuencargito.com'||(url.hostname===SEO_HOST&&url.protocol!=='https:')){
  url.hostname=SEO_HOST;url.protocol='https:';url.port=''
  return new Response(null,{status:308,headers:{Location:url.href,'cache-control':'public,max-age=3600'}})
 }
 const publicPage=path==='/'||path==='/catalogo'||path==='/robots.txt'||path==='/sitemap.xml'||path.startsWith('/foto/')||path.startsWith('/foto-producto/')||path.startsWith('/producto/')
 const shareImage=path==='/app-icon-512.png'||path===SHARE_LOGO
 const routed=request.method==='HEAD'&&publicPage?new Request(request.url,{method:'GET',headers:request.headers}):request
 const response=await storeHandler.fetch(routed,env,ctx)
 const headers=new Headers(response.headers)
 headers.set('X-Content-Type-Options','nosniff')
 headers.set('X-Frame-Options','DENY')
 headers.set('Referrer-Policy','no-referrer')
 headers.set('Permissions-Policy','camera=(self), geolocation=(self), microphone=()')
 if(!headers.has('content-security-policy'))headers.set('Content-Security-Policy',"frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'")
 else if(!headers.get('content-security-policy').includes('frame-ancestors'))headers.set('Content-Security-Policy',headers.get('Content-Security-Policy')+"; frame-ancestors 'none'")
 if(path.startsWith('/api/')||path==='/admin')headers.set('Cache-Control','private, no-store')
 if(url.hostname!==SEO_HOST||(!publicPage&&!shareImage)||response.status>=400)headers.set('X-Robots-Tag','noindex, nofollow')
 return new Response(request.method==='HEAD'?null:response.body,{status:response.status,statusText:response.statusText,headers})
}}
