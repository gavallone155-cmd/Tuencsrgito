import fs from 'node:fs'
import path from 'node:path'
const out='dist'
fs.rmSync(out,{recursive:true,force:true})
fs.mkdirSync(out+'/server',{recursive:true})
fs.mkdirSync(out+'/assets/foto',{recursive:true})
const catalog=fs.readFileSync('worker/products.json','utf8'),page=fs.readFileSync('worker/store.html','utf8')
const photos=Object.assign({},...fs.readdirSync('worker/photos').filter(file=>file.endsWith('.json')).sort().map(file=>JSON.parse(fs.readFileSync(path.join('worker/photos',file),'utf8'))))
for(const [key,data] of Object.entries(photos)){if(!/^[a-zA-Z0-9_.-]+$/.test(key))throw Error('Nombre de foto inválido');fs.writeFileSync(path.join(out,'assets/foto',key+'.webp'),Buffer.from(data.split(',')[1],'base64'))}
fs.cpSync('worker/media',out+'/assets/media',{recursive:true})
const views=JSON.parse(fs.readFileSync('worker/product-images.json','utf8'))
for(const [id,entry] of Object.entries(views)){
 if(!JSON.parse(catalog).some(x=>x.id===id)||!entry.images.every(url=>url.startsWith('/foto/'+id+'-vista-')&&photos[url.slice(6)]))throw Error('Galería incompleta para '+id)
}
const originalDir=process.env.TUENCARGUITO_FOTOS_ORIGINALES
if(originalDir){
 const originalAssets=path.join(out,'assets','foto-original')
 fs.mkdirSync(originalAssets,{recursive:true})
 for(const key of Object.keys(photos)){
  const filename=key+'.webp'
  const source=path.join(originalDir,filename)
  if(fs.existsSync(source))fs.copyFileSync(source,path.join(originalAssets,filename))
 }
}
const icons=JSON.parse(fs.readFileSync('worker/app-icons.json','utf8'))
for(const [name,data] of Object.entries(icons))fs.writeFileSync(path.join(out,'assets','app-'+name),Buffer.from(data,'base64'))
const source='const productViews='+JSON.stringify(views)+';\nconst catalog='+catalog+';\nconst page='+JSON.stringify(page)+';\n'+fs.readFileSync('worker/auth.js','utf8')+'\n'+fs.readFileSync('worker/seo.js','utf8')+'\n'+fs.readFileSync('worker/bcv.js','utf8')+'\n'+fs.readFileSync('worker/index.js','utf8')
fs.writeFileSync(out+'/server/index.js',source)
console.log('Compilado: '+Object.keys(photos).length+' imágenes y Worker independiente.')
