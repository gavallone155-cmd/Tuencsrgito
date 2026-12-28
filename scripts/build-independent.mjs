import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
const out='dist'
fs.rmSync(out,{recursive:true,force:true})
fs.mkdirSync(out+'/server',{recursive:true})
fs.mkdirSync(out+'/assets/foto',{recursive:true})
const retailPriceSource=fs.readFileSync('worker/retail-price.js','utf8')
const catalog=fs.readFileSync('worker/products.json','utf8'),page=fs.readFileSync('worker/store.html','utf8').replace('/* COMMERCE_UI */',()=>fs.readFileSync('worker/commerce-ui.js','utf8')).replace('/* ADMIN_PUSH_UI */',()=>fs.readFileSync('worker/admin-push-ui.js','utf8')).replace('/* RETAIL_PRICE */',()=>retailPriceSource).replace('/* CUSTOMER_PUSH_UI */',()=>fs.readFileSync('worker/customer-push-ui.js','utf8')).replace('/* STORE_OPERATIONS_UI */',()=>fs.readFileSync('worker/store-operations-ui.js','utf8')).replace('/* INVENTORY_UI */',()=>fs.readFileSync('worker/inventory-ui.js','utf8'))
const photos=Object.assign({},...fs.readdirSync('worker/photos').filter(file=>file.endsWith('.json')).sort().map(file=>JSON.parse(fs.readFileSync(path.join('worker/photos',file),'utf8'))))
for(const [key,data] of Object.entries(photos)){if(!/^[a-zA-Z0-9_.-]+$/.test(key))throw Error('Nombre de foto inválido');fs.writeFileSync(path.join(out,'assets/foto',key+'.webp'),Buffer.from(data.split(',')[1],'base64'))}
fs.cpSync('worker/media',out+'/assets/media',{recursive:true})
fs.writeFileSync(out+'/assets/media/welcome.mp4',Buffer.from(fs.readFileSync('worker/welcome.b64','utf8'),'base64'))
const views=JSON.parse(fs.readFileSync('worker/product-images.json','utf8'))
const products=JSON.parse(catalog)
for(const [id,entry] of Object.entries(views)){
 if(!products.some(x=>x.id===id)||!entry.images.every(url=>url.startsWith('/foto/'+id+'-vista-')&&photos[url.slice(6)]))throw Error('Galería incompleta para '+id)
}
// Keep full-size catalog photos local and retain optional overrides for the operator.
const originalAssets=path.join(out,'assets','foto-original')
fs.mkdirSync(originalAssets,{recursive:true})
const placeholders=new Set(['/foto/missing','/foto/beb5d857-c13a-521d-bf00-003320f0b468'])
const catalogPaths=products.flatMap(p=>[p.img,...p.extra])
for(const url of catalogPaths){
 if(!/^\/foto\/[a-zA-Z0-9_-]+$/.test(url)||!photos[url.slice(6)])throw Error('Referencia de foto inválida '+url)
 if(placeholders.has(url))continue
 const filename=url.slice(6)+'.webp'
 const local=path.join('worker','originals',filename)
 const image=fs.readFileSync(local)
 if(image.toString('ascii',0,4)!=='RIFF'||image.toString('ascii',8,12)!=='WEBP'||image.readUInt32LE(4)+8!==image.length)throw Error('WebP inválido '+local)
 fs.writeFileSync(path.join(originalAssets,filename),image)
}
const originalDir=process.env.TUENCARGUITO_FOTOS_ORIGINALES
if(originalDir){
 for(const key of Object.keys(photos)){
  const filename=key+'.webp'
  const source=path.join(originalDir,filename)
  if(fs.existsSync(source))fs.copyFileSync(source,path.join(originalAssets,filename))
 }
}
const icons=JSON.parse(fs.readFileSync('worker/app-icons.json','utf8'))
for(const [name,data] of Object.entries(icons))fs.writeFileSync(path.join(out,'assets','app-'+name),Buffer.from(data,'base64'))
const source='const catalogBarcodes='+fs.readFileSync('worker/manufacturer-barcodes.json','utf8')+';\nconst productViews='+JSON.stringify(views)+';\nconst catalog='+catalog+';\nconst page='+JSON.stringify(page)+';\n'+fs.readFileSync('worker/auth.js','utf8')+'\n'+fs.readFileSync('worker/seo.js','utf8')+'\n'+fs.readFileSync('worker/bcv.js','utf8')+'\n'+fs.readFileSync('worker/admin-push.js','utf8')+'\n'+fs.readFileSync('worker/customer-push.js','utf8')+'\n'+fs.readFileSync('worker/commerce.js','utf8')+'\n'+retailPriceSource+'\n'+fs.readFileSync('worker/inventory-tools.js','utf8')+'\n'+fs.readFileSync('worker/store-operations.js','utf8')+'\n'+fs.readFileSync('worker/index.js','utf8')
const bundled=await build({stdin:{contents:source,resolveDir:process.cwd(),sourcefile:'encarguito.js'},bundle:true,format:'esm',platform:'browser',target:'es2022',write:false})
fs.writeFileSync(out+'/server/index.js',bundled.outputFiles[0].contents)
fs.copyFileSync('worker/admin-sw.js',out+'/assets/admin-sw.js')
fs.copyFileSync('node_modules/@zxing/library/umd/index.min.js',out+'/assets/scanner.js')
console.log('Compilado: '+Object.keys(photos).length+' imágenes y Worker independiente.')
