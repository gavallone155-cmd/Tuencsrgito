// Public-facing metadata and crawlable catalog. Never serialize entire inventory rows.
const SEO_ORIGIN='https://www.tuencargito.com'
const SEO_HOST=new URL(SEO_ORIGIN).hostname
const SHARE_LOGO='/media/tu-encarguito-4k.jpg'
const SEO_NAME='Tu Encarguito USA · Valera'
const SEO_DESCRIPTION='Tu mejor opción en Valera, Trujillo, para hacer encargos de Estados Unidos desde Venezuela. Ropa, calzado, bolsos, belleza y marcas originales. Visítanos en el C.C. Lameda, local 10.'
const seoId=id=>'/producto/'+encodeURIComponent(id)
const seoJson=data=>JSON.stringify(data).replaceAll('<','\\u003c')
const seoEscape=value=>encodeText(value??'')
const seoImage=path=>typeof path==='string'&&/^\/foto(?:-producto)?\/[a-zA-Z0-9_.-]+$/.test(path)?path:'/foto/logo'
const seoStore={"@context":"https://schema.org","@type":"Store","@id":SEO_ORIGIN+"/#tienda",name:SEO_NAME,url:SEO_ORIGIN+"/",description:SEO_DESCRIPTION,logo:SEO_ORIGIN+"/foto/logo",image:SEO_ORIGIN+"/foto/hero",telephone:"+584125102502",address:{"@type":"PostalAddress",streetAddress:"C.C. Lameda, local 10",addressLocality:"Valera",addressRegion:"Trujillo",addressCountry:"VE"}}
const seoWebSite={"@context":"https://schema.org","@type":"WebSite","@id":SEO_ORIGIN+"/#web",name:"Tu Encarguito USA",url:SEO_ORIGIN+"/",inLanguage:"es-VE",publisher:{"@id":SEO_ORIGIN+"/#tienda"}}
const seoMeta=(title,description,path,image=SHARE_LOGO,type='website')=>{
 const u=SEO_ORIGIN+path
 const imageUrl=seoEscape(SEO_ORIGIN+image)
 const imageAlt=seoEscape(image===SHARE_LOGO?'Logo de Tu Encarguito USA':title)
 const imageDetails=image===SHARE_LOGO?'<meta property="og:image:type" content="image/jpeg"><meta property="og:image:width" content="3840"><meta property="og:image:height" content="2160">':''
 return `<title>${seoEscape(title)}</title><meta name="description" content="${seoEscape(description)}"><link rel="canonical" href="${seoEscape(u)}"><meta property="og:site_name" content="Tu Encarguito USA"><meta property="og:locale" content="es_VE"><meta property="og:type" content="${type}"><meta property="og:title" content="${seoEscape(title)}"><meta property="og:description" content="${seoEscape(description)}"><meta property="og:url" content="${seoEscape(u)}"><meta property="og:image" content="${imageUrl}"><meta property="og:image:alt" content="${imageAlt}">${imageDetails}<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${imageUrl}">`
}
const seoLD=data=>`<script type="application/ld+json">${seoJson(data)}</script>`
const seoHomeMeta=()=>seoMeta('Tu Encarguito USA | Encargos de Estados Unidos en Valera, Trujillo',SEO_DESCRIPTION,'/')+seoLD([seoStore,seoWebSite])
const seoPage=(title,description,path,content,schema,image,type)=>`<!doctype html><html lang="es-VE"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="/foto/logo"><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" sizes="180x180" href="/app-icon-180.png?v=2"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Tu Encarguito"><meta name="theme-color" content="#f3f5f8">${seoMeta(title,description,path,image,type)}${seoLD(schema)}<style>
*{box-sizing:border-box}body{margin:0;background:#f3f5f8;color:#09234b;font:16px/1.55 Arial,sans-serif}a{color:#173d76}header{background:white;border-bottom:1px solid #dce3ec;padding:14px 0}header a{display:inline-flex;align-items:center;gap:12px;text-decoration:none;font-weight:bold}header img{width:52px;height:52px;object-fit:contain}.wrap{max-width:1100px;width:92%;margin:auto}main{padding:32px 0 55px}h1{font-size:clamp(26px,4vw,42px);line-height:1.15}h2{margin-top:36px}.card{padding:24px;background:#fff;border:1px solid #dce3ec;border-radius:16px}.product{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:30px}.product img{width:100%;max-height:560px;object-fit:contain;border-radius:12px}.price{font-size:28px;font-weight:bold}.btn{display:inline-block;background:#0c3369;color:white;text-decoration:none;padding:13px 22px;border-radius:9px;font-weight:bold}.btn.secondary{background:#e8eef7;color:#0c3369}.actions{display:flex;gap:12px;flex-wrap:wrap}.list{display:grid;grid-template-columns:repeat(auto-fill,minmax(215px,1fr));gap:9px 20px;padding:0;list-style:none}.list li{display:flex;flex-direction:column;padding:12px;background:white;border-radius:12px;overflow-wrap:anywhere}.list a{display:grid;gap:8px;text-decoration:none}.list a:hover{text-decoration:underline}.list img{width:100%;aspect-ratio:1;object-fit:contain;border-radius:8px;background:#f5f7f9}.list strong{margin-top:auto;padding-top:5px}.alternates{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.alternates img{width:72px;height:72px;background:#f5f7f9}.product .main-image{height:auto}.anchors{display:flex;flex-wrap:wrap;gap:12px}.breadcrumb{font-size:14px;margin-bottom:18px}footer{background:white;padding:25px 0;border-top:1px solid #dce3ec}@media(max-width:650px){.list{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.list li{font-size:14px;padding:8px}.product{grid-template-columns:1fr}.card{padding:16px}}
</style></head><body><header><div class="wrap"><a href="/"><img src="/foto/logo" alt="Tu Encarguito USA">Tu Encarguito USA · Valera</a></div></header><main class="wrap">${content}</main><footer><div class="wrap"><b>Tu Encarguito USA</b><br>C.C. Lameda, local 10 · Valera, Trujillo, Venezuela<br><a href="https://wa.me/584125102502">WhatsApp: +58 412 510 2502</a> · <a href="/">Tienda en línea</a></div></footer></body></html>`
const seoHTML=html=>new Response(html,{headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-cache','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'self'; script-src 'none'; style-src 'unsafe-inline'; img-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"}})
const seoPublicProducts=async db=>[...(await inventory(db)).values()].filter(p=>typeof p.n==='string'&&p.n&&typeof p.id==='string'&&p.id&&p.stock!==0&&validPrice(p.promo??p.p))
function seoCatalog(items){
 const groups=new Map()
 for(const p of items){const category=p.c||'Otros';if(!groups.has(category))groups.set(category,[]);groups.get(category).push(p)}
 const sections=[...groups.entries()].sort(([a],[b])=>a.localeCompare(b,'es'))
 const anchors=sections.map(([category],i)=>`<a href="#categoria-${i}">${seoEscape(category)}</a>`).join('')
 const lists=sections.map(([category,products],i)=>`<section id="categoria-${i}"><h2>${seoEscape(category)}</h2><ul class="list">${products.sort((a,b)=>a.n.localeCompare(b.n,'es')).map(p=>`<li><a href="${seoEscape(seoId(p.id))}"><img loading="lazy" decoding="async" src="${seoEscape(seoImage(p.img))}" alt="">${seoEscape(p.n)}</a><strong>US$ ${(p.promo??p.p).toFixed(2)}</strong></li>`).join('')}</ul></section>`).join('')
 const content=`<nav class="breadcrumb"><a href="/">Inicio</a> / Catálogo</nav><h1>Catálogo de marcas y productos en Valera</h1><p>${seoEscape(SEO_DESCRIPTION)}</p><p>Explora ${items.length} productos disponibles para consulta en nuestro catálogo.</p><p class="anchors">${anchors}</p><div class="card">${lists}</div>`
 return seoHTML(seoPage('Catálogo de ropa, calzado y marcas | Tu Encarguito USA',SEO_DESCRIPTION,'/catalogo',content,{"@context":"https://schema.org","@type":"CollectionPage",name:"Catálogo Tu Encarguito USA",url:SEO_ORIGIN+"/catalogo",isPartOf:{"@id":SEO_ORIGIN+"/#web"}}))
}
function seoProduct(p){
 const path=seoId(p.id),image=seoImage(p.img)+'?calidad=original',price=(p.promo??p.p).toFixed(2),brand=typeof p.brand==='string'?p.brand.trim():''
 const title=p.n+' | Tu Encarguito USA, Valera'
 const description=p.n+' · '+(p.c||'Productos')+' en Tu Encarguito USA, Valera, Trujillo. Consulta disponibilidad, precio y encargos de Estados Unidos por WhatsApp.'
 const schema={"@context":"https://schema.org","@type":"Product",name:p.n,url:SEO_ORIGIN+path,image:SEO_ORIGIN+image,description,sku:p.id,category:p.c,offers:{"@type":"Offer",priceCurrency:"USD",price,url:SEO_ORIGIN+path,seller:{"@id":SEO_ORIGIN+"/#tienda"}}}
 if(brand)schema.brand={"@type":"Brand",name:brand}
 if(p.stock>0)schema.offers.availability="https://schema.org/InStock"
 const alternates=(p.extra||[]).map((src,i)=>`<a aria-label="Ampliar foto ${i+2}" href="${seoEscape(seoImage(src))}?calidad=original"><img loading="lazy" src="${seoEscape(seoImage(src))}" alt="${seoEscape(p.n)} · vista ${i+2}"></a>`).join('')
 const wa='https://wa.me/584125102502?text='+encodeURIComponent('Hola Tu Encarguito, quisiera consultar disponibilidad de '+p.n+'.')
 const content=`<nav class="breadcrumb"><a href="/">Inicio</a> / <a href="/catalogo">Catálogo</a> / ${seoEscape(p.n)}</nav><article class="card product"><div><a href="${seoEscape(image)}"><img class="main-image" src="${seoEscape(image)}" alt="${seoEscape(p.n)}" width="560" height="560"></a><div class="alternates">${alternates}</div></div><div><h1>${seoEscape(p.n)}</h1>${brand?'<p>Marca: '+seoEscape(brand)+'</p>':''}<p class="price">$${price} USD</p><p>Consulta disponibilidad, tallas y opciones de entrega o retiro en nuestro local de Valera.</p><p class="actions"><a class="btn" href="${seoEscape(wa)}">Consultar por WhatsApp</a><a class="btn secondary" href="/?producto=${encodeURIComponent(p.id)}">Ver en la tienda</a></p></div></article><p><a href="/catalogo">Ver más productos del catálogo</a></p>`
 const trail={"@context":"https://schema.org","@type":"BreadcrumbList",itemListElement:['Inicio','Catálogo',p.n].map((name,i)=>({"@type":"ListItem",position:i+1,name,item:SEO_ORIGIN+['/','/catalogo',path][i]}))}
 return seoHTML(seoPage(title,description,path,content,[schema,trail],image,'product'))
}
async function seoRoute(request,env,url){
 if(!['GET','HEAD'].includes(request.method))return null
 const path=url.pathname
 const canonical=url.hostname===SEO_HOST
 if(path==='/robots.txt')return new Response('User-agent: *\nAllow: /\n'+(canonical?'Sitemap: '+SEO_ORIGIN+'/sitemap.xml\n':''),{headers:{'content-type':'text/plain;charset=utf-8','cache-control':'public,max-age=300'}})
 if(path==='/sitemap.xml'||path==='/catalogo'||path.startsWith('/producto/')){
  const items=await seoPublicProducts(env.DB)
  if(path==='/sitemap.xml')return new Response('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+['/','/catalogo',...items.map(p=>seoId(p.id))].map(p=>'<url><loc>'+seoEscape(SEO_ORIGIN+p)+'</loc></url>').join('')+'</urlset>',{headers:{'content-type':'application/xml;charset=utf-8','cache-control':'public,max-age=300'}})
  if(path==='/catalogo')return seoCatalog(items)
  const p=items.find(p=>seoId(p.id)===path)
  return p?seoProduct(p):new Response('Producto no encontrado. Visita el catálogo.',{status:404,headers:{'content-type':'text/plain;charset=utf-8'}})
 }
 return null
}
