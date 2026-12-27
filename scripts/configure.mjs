import fs from 'node:fs'
const raw=JSON.parse(fs.readFileSync('wrangler.template.json','utf8'))
const id=process.env.ENCARGUITO_D1_ID
const owner=process.env.ENCARGUITO_OWNER_EMAIL
const admin=process.env.ENCARGUITO_ADMIN_EMAIL||''
if(!id||!/^[-a-f0-9]{36}$/i.test(id))throw Error('Configura ENCARGUITO_D1_ID con el ID de la base D1 creada.')
if(!owner||!owner.includes('@'))throw Error('Configura ENCARGUITO_OWNER_EMAIL con el correo del dueño.')
raw.d1_databases[0].database_id=id
raw.vars.STORE_OWNER=owner
raw.vars.STORE_ADMIN=admin
fs.writeFileSync('wrangler.local.json',JSON.stringify(raw,null,2)+'\n')
console.log('Configuración local creada. No contiene contraseñas ni tokens.')
