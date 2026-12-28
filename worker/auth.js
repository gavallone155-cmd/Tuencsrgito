// Authentication belongs to this store. Never trust identity headers from clients.
const enc=new TextEncoder()
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('')
const sha=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)))
const randomToken=()=>hex(crypto.getRandomValues(new Uint8Array(32)))
const same=(a,b)=>{a=String(a);b=String(b);let x=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)x|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return x===0}
const normalizedEmail=s=>String(s||'').trim().toLowerCase()
const ownEmails=env=>[env.STORE_OWNER,env.STORE_ADMIN].filter(Boolean).map(normalizedEmail)
const passwordOK=p=>typeof p==='string'&&p.length>=8&&p.length<=128
async function passHash(password,pepper,salt=randomToken()){
 // Workers caps native PBKDF2 at 100,000 iterations. A separate high-entropy secret
 // prevents offline verification using the database alone.
 const pepperKey=await crypto.subtle.importKey('raw',enc.encode(pepper),{name:'HMAC',hash:'SHA-256'},false,['sign'])
 const material=await crypto.subtle.sign('HMAC',pepperKey,enc.encode(password))
 const key=await crypto.subtle.importKey('raw',material,{name:'PBKDF2'},false,['deriveBits'])
 const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(salt),iterations:100000},key,256)
 return salt+':'+hex(bits)
}
async function checkPassword(password,stored,pepper){
 const value=typeof stored==='string'&&/^[a-f0-9]{64}:[a-f0-9]{64}$/.test(stored)?stored:'0'.repeat(64)+':'+ '0'.repeat(64)
 const digest=await passHash(password,pepper,value.split(':')[0]);return !!stored&&same(digest,value)
}
const cookieName='__Host-encarguito'
const sessionSeconds=remember=>remember?7*24*3600:12*3600
const backupCode=()=>randomToken().slice(0,24).toUpperCase().match(/.{1,6}/g).join('-')
const normalizeBackup=code=>String(code||'').trim().replaceAll('-','').toUpperCase()
async function createBackupCodes(request,env,email){
 const input=await request.json().catch(()=>null)
 if(!passwordOK(input?.password)||!await rateLimit(request,env,'backup-create',email))return fail('Revisa la contraseña o vuelve a intentarlo más tarde.',403)
 const account=await env.DB.prepare('SELECT password_hash FROM auth_accounts WHERE email=?').bind(email).first()
 if(!await checkPassword(input.password,account?.password_hash,env.AUTH_PEPPER))return fail('Contraseña incorrecta.',403)
 const codes=Array.from({length:6},backupCode)
 const replacements=await Promise.all(codes.map(async code=>env.DB.prepare('INSERT INTO auth_backup_codes VALUES(?,?,?)').bind(await sha(normalizeBackup(code)),email,Date.now())))
 await env.DB.batch([env.DB.prepare('DELETE FROM auth_backup_codes WHERE email=?').bind(email),...replacements])
 return json({codes})
}

const authCookie=(token,age)=>cookieName+'='+token+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Lax'
function sessionToken(req){const m=(req.headers.get('cookie')||'').match(/(?:^|;\s*)__Host-encarguito=([a-f0-9]{64})(?:;|$)/);return m?.[1]||''}
async function getIdentity(req,env){
 const token=sessionToken(req);if(!token)return ''
 const row=await env.DB.prepare('SELECT email FROM auth_sessions WHERE token_hash=? AND expires>?').bind(await sha(token),Date.now()).first()
 return row?.email||''
}
async function permitted(email,env){
 return ownEmails(env).includes(email)||!!(await env.DB.prepare('SELECT email FROM staff WHERE email=?').bind(email).first())
}
async function rateLimit(req,env,kind,email=''){
 const ip=req.headers.get('CF-Connecting-IP')||'unknown',now=Date.now(),window=Math.floor(now/900000)
 const bucket=await sha(kind+'|'+ip+'|'+email+'|'+window)
 const r=await env.DB.prepare('INSERT INTO auth_attempts(bucket,count,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count').bind(bucket,(window+2)*900000).first()
 return r.count<=8
}
const shellHeaders={'content-type':'text/html;charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','content-security-policy':"default-src 'self'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"}
const escapeAuth=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const formCookieName='__Host-encarguito-form'
const formCookie=token=>formCookieName+'='+token+'; Path=/; Max-Age=1800; Secure; HttpOnly; SameSite=Strict'
function hasFormProof(req,form){
 const cookie=(req.headers.get('cookie')||'').match(/(?:^|;\s*)__Host-encarguito-form=([a-f0-9]{64})(?:;|$)/)?.[1]||''
 const submitted=String(form.get('csrf')||'')
 return /^[a-f0-9]{64}$/.test(cookie)&&same(cookie,submitted)
}
function loginPage(mode,message='',status=200,retryToken=''){
 const csrf=randomToken()
 const recover=mode==='recover',backup=mode==='backup-access'
 const help=mode==='login'?`<div class="links"><a href="/recover">Activar mi cuenta o recuperar contraseña</a><a href="/backup-access">Usar un código de respaldo</a><a href="/activate">Ya tengo un código de activación</a><details><summary>¿Es la primera vez que abres la tienda?</summary><p>Si eres la persona propietaria, usa el correo registrado y el código de instalación de Cloudflare. El equipo entra con su invitación.</p><a href="/setup">Configurar cuenta propietaria</a></details></div>`:'<a href="/login">Volver al inicio de sesión</a>'
 const first=mode==='first-login',setup=mode==='setup',activation=mode==='activate',title=first?'Elige tu contraseña':backup?'Recuperar con código de respaldo':recover?'Recuperar acceso':setup?'Configurar cuenta propietaria':activation?'Activar tu acceso':'Acceso al equipo'
 const validRetry=/^[a-f0-9]{64}$/.test(retryToken)?retryToken:''
 const fields=first?'<label>Correo electrónico<input name="email" type="email" required autocomplete="username" maxlength="180"></label><label>Clave temporal<input name="temporary" type="password" required autocomplete="current-password" maxlength="128"></label>':activation?(validRetry?'<input id="token" name="token" type="hidden" value="'+validRetry+'"><script>if(location.search)history.replaceState(null,"","/activate")</script>':'<div id="activation-code"><label>Código de activación<input id="token" name="token" type="text" value="'+validRetry+'" required autocomplete="off" spellcheck="false" autocapitalize="none" maxlength="64"></label><p>Si el enlace no se abrió correctamente, pega el código privado de tu correo.</p></div><script>const tokenInput=document.getElementById("token");const fragment=location.hash.slice(1);if(/^[a-f0-9]{64}$/.test(fragment)){tokenInput.value=fragment;history.replaceState(null,"","/activate");}if(/^[a-f0-9]{64}$/.test(tokenInput.value)){tokenInput.type="hidden";document.getElementById("activation-code").hidden=true}</script>'):'<label>Correo electrónico<input name="email" type="email" required autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="180"></label>'+(setup?'<label>Código de instalación<input name="token" type="password" required autocomplete="off"></label>':backup?'<label>Código de respaldo<input name="token" required autocomplete="off" maxlength="28" spellcheck="false"></label>':'')
 return new Response('<!DOCTYPE html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="manifest" href="/manifest.webmanifest?admin=1"><link rel="apple-touch-icon" sizes="180x180" href="/app-icon-180.png?v=2"><meta name="apple-mobile-web-app-title" content="Encarguito Admin"><meta name="apple-mobile-web-app-capable" content="yes"><title>'+title+' | Tu Encarguito</title><style>body{background:linear-gradient(160deg,#cfedf8,#f4f8fc 58%);font:16px system-ui;color:#14334e;display:grid;place-items:center;min-height:100vh;margin:0;padding:14px;box-sizing:border-box}main{width:min(420px,100%);background:#fff;border-radius:18px;padding:27px;box-sizing:border-box;box-shadow:0 8px 40px #1233}img{width:70px;height:70px;object-fit:contain}h1{font-size:25px;margin:12px 0}label{display:grid;gap:7px;margin:13px 0;font-weight:600}input{font:inherit;padding:12px;border:1px solid #b9cbd7;border-radius:8px;box-sizing:border-box;width:100%}.password-row{position:relative}.password-row input{padding-right:92px}.password-row button{position:absolute;right:5px;top:5px;width:auto;margin:0;padding:8px 9px;font-size:13px;background:#e8eef4;color:#14334e}button{width:100%;border:0;border-radius:8px;background:#113b67;color:white;font:700 16px system-ui;padding:12px;margin-top:10px}a{display:inline-block;color:#235c86;margin-top:15px}p{font-size:14px;line-height:1.5;color:#526978}.error{color:#a42525}.notice{color:#155943;background:#e6f7f0;padding:12px;border-radius:10px}.links{border-top:1px solid #d9e4ef;margin-top:18px}.links a,summary{font-size:14px;line-height:1.4}summary{margin-top:15px;cursor:pointer}a{margin-right:10px}h1{letter-spacing:-.04em}</style><main><img src="/foto/logo" alt="Tu Encarguito"><h1>'+title+'</h1><p>Tu Encarguito USA · Valera</p>'+(message?'<p class="'+(status>=400?'error':'notice')+'" role="alert">'+escapeAuth(message)+'</p>':'')+'<form method="post" action="/'+mode+'"><input type="hidden" name="csrf" value="'+csrf+'">'+fields+(mode==='login'?'<label style="display:flex;align-items:center;gap:8px;font-size:14px"><input style="width:auto" type="checkbox" name="remember" value="yes">Mantener mi sesión 7 días en este dispositivo</label>':'')+(recover?'<p>Usa el correo que la tienda autorizó para tu acceso. El enlace privado vence en 30 minutos y se usa una sola vez.</p><button>Recibir enlace por correo</button>':'<label for="password">Contraseña</label><div class="password-row"><input id="password" name="password" type="password" required '+(setup||activation||backup||first?'minlength="8" autocomplete="new-password"':'autocomplete="current-password"')+' maxlength="128"><button type="button" id="toggle-password" aria-controls="password" aria-pressed="false">Mostrar</button></div><script>const toggle=document.getElementById("toggle-password"),password=document.getElementById("password");toggle.addEventListener("click",()=>{const show=password.type==="password";password.type=show?"text":"password";toggle.textContent=show?"Ocultar":"Mostrar";toggle.setAttribute("aria-pressed",String(show))});</script>'+(setup||activation?'<p>Elige una contraseña de al menos 8 caracteres.</p>':'')+'<button>'+ (first?'Guardar contraseña':setup?'Configurar cuenta':activation?'Activar acceso':'Iniciar sesión')+'</button>')+'</form>'+help+'<a href="/">Volver a la tienda</a></main></html>',{status,headers:{...shellHeaders,'set-cookie':formCookie(csrf)}})
}
const redirectAuth=(path,cookie)=>new Response(null,{status:303,headers:{location:path,'cache-control':'no-store',...(cookie?{'set-cookie':cookie}:{})}})
async function authRoutes(req,env,url){
 const path=url.pathname,db=env.DB,mode=path.slice(1)
 if(path==='/logout'){
  const token=sessionToken(req);if(token)await db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind(await sha(token)).run()
  return redirectAuth('/login',authCookie('',0))
 }
 if(!['/login','/setup','/activate','/recover','/backup-access','/first-login'].includes(path))return null
 if(req.method==='GET'){
  if(mode==='activate'&&url.searchParams.has('key')){
   const key=url.searchParams.get('key')||''
   if(!/^[a-f0-9]{64}$/.test(key))return loginPage(mode,'Enlace de activación no válido. Abre el correo más reciente.',403)
   const invite=await db.prepare('SELECT email FROM auth_invites WHERE token_hash=? AND expires>?').bind(await sha(key),Date.now()).first()
   if(!invite||!await permitted(invite.email,env))return loginPage(mode,'Enlace no válido o vencido. Abre el correo más reciente.',403)
   return loginPage(mode,'',200,key)
  }
  return loginPage(mode)
 }
 if(!env.AUTH_PEPPER||String(env.AUTH_PEPPER).length<32)return loginPage(mode,'El propietario debe configurar el servicio de acceso.',503)
 // Safari and other browsers may send Origin: null when a private form uses
 // Keep explicit cross-origin posts blocked. Safari may omit Origin for the activation form.
 const origin=req.headers.get('origin'),opaqueOrigin=origin===null||origin==='null'
 if(req.method!=='POST'||req.headers.get('sec-fetch-site')==='cross-site'||(!opaqueOrigin&&origin!==url.origin))return loginPage(mode,'Solicitud no válida.',403)
 let form;try{form=await req.formData()}catch{return loginPage(mode,'Datos no válidos.',400)}
 const email=normalizedEmail(form.get('email')),pass=String(form.get('password')||''),token=String(form.get('token')||'')
 const fetchSite=req.headers.get('sec-fetch-site')
 const activationProof=mode==='activate'&&/^[a-f0-9]{64}$/.test(token)&&(!fetchSite||fetchSite==='same-origin')
 if(opaqueOrigin&&!hasFormProof(req,form)&&!activationProof&&fetchSite!=='same-origin')return loginPage(mode,'La sesión del formulario expiró. Intenta de nuevo.',403,mode==='activate'?token:'')
 if(!await rateLimit(req,env,mode))return loginPage(mode,'Demasiados intentos. Espera 15 minutos.',429,mode==='activate'?token:'')
 if(mode==='recover'){
  if(!env.RESEND_API_KEY||!env.ACCESS_FROM)return loginPage(mode,'El envío de correo aún no está configurado. Solicita un enlace en Usuarios y roles. Si es el primer acceso de la dueña, usa Configurar cuenta propietaria desde el inicio de sesión.',503)
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||email.length>180)return loginPage(mode,'Escribe un correo válido.',400)
  const accepted=()=>loginPage(mode,'Si tu correo está autorizado, recibirás un enlace. Revisa también la carpeta de correo no deseado.')
  if(!await rateLimit(req,env,'mailbox',email)||!await permitted(email,env))return accepted()
  const key=randomToken(),digest=await sha(key)
  const link='https://www.tuencargito.com/activate#'+key
  const existing=await db.prepare('SELECT expires FROM auth_invites WHERE email=?').bind(email).first()
  if(existing&&existing.expires>Date.now()+29*60000&&existing.expires<=Date.now()+30*60000)return accepted()
  try{
   const sent=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Authorization:'Bearer '+env.RESEND_API_KEY},body:JSON.stringify({
    from:env.ACCESS_FROM,to:[email],subject:'Tu Encarguito · Activa tu acceso',text:'Abre este enlace privado para crear tu contraseña o cambiarla. Vence en 30 minutos.\n\n'+link+'\n\nSi no lo solicitaste, ignora este correo. No compartas el enlace.'
   }),signal:AbortSignal.timeout(8000)})
   if(!sent.ok)throw Error()
   await db.prepare('INSERT INTO auth_invites VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET token_hash=excluded.token_hash,expires=excluded.expires').bind(digest,email,Date.now()+30*60000).run()
  }catch{console.warn('No se pudo procesar el correo de acceso')}
  return accepted()
 }
 if(!passwordOK(pass))return loginPage(mode,'La contraseña debe tener entre 8 y 128 caracteres.',400,mode==='activate'?token:'')
 if(mode==='setup'){
  if(!env.SETUP_TOKEN||String(env.SETUP_TOKEN).length<32||!same(token,env.SETUP_TOKEN)||email!==normalizedEmail(env.STORE_OWNER))return loginPage(mode,'Código o correo incorrectos.',403)
  if(await db.prepare('SELECT email FROM auth_accounts WHERE email=?').bind(email).first())return loginPage(mode,'La cuenta propietaria ya está configurada.',409)
  const hash=await passHash(pass,env.AUTH_PEPPER)
  const r=await db.prepare('INSERT OR IGNORE INTO auth_accounts(email,password_hash) VALUES(?,?)').bind(email,hash).run()
  if(!r.meta.changes)return loginPage(mode,'La cuenta ya está configurada.',409)
  return redirectAuth('/login')
 }
 if(mode==='backup-access'){
  const code=normalizeBackup(token)
  const invalid=()=>loginPage(mode,'Correo o código inválido, o el código ya se usó.',403)
  if(!/^[A-F0-9]{24}$/.test(code)||!await permitted(email,env))return invalid()
  const hash=await sha(code)
  const match=await db.prepare('SELECT email FROM auth_backup_codes WHERE token_hash=? AND email=?').bind(hash,email).first()
  if(!match)return invalid()
  const passwordHash=await passHash(pass,env.AUTH_PEPPER)
  const claimed=await db.prepare('DELETE FROM auth_backup_codes WHERE token_hash=? AND email=? RETURNING email').bind(hash,email).first()
  if(!claimed)return invalid()
  await db.batch([
   db.prepare('UPDATE auth_accounts SET password_hash=?,must_change=0 WHERE email=?').bind(passwordHash,email),
   db.prepare('DELETE FROM auth_sessions WHERE email=?').bind(email),
   db.prepare('DELETE FROM auth_invites WHERE email=?').bind(email),
  ])
  return redirectAuth('/login')
 }
 if(mode==='activate'){
  if(!/^[a-f0-9]{64}$/.test(token))return loginPage(mode,'Enlace no válido o vencido.',403)
  const h=await sha(token),invite=await db.prepare('SELECT email FROM auth_invites WHERE token_hash=? AND expires>?').bind(h,Date.now()).first()
  if(!invite||!await permitted(invite.email,env))return loginPage(mode,'Enlace no válido o vencido.',403)
  const passwordHash=await passHash(pass,env.AUTH_PEPPER)
  const claimed=await db.prepare('DELETE FROM auth_invites WHERE token_hash=? AND expires>? RETURNING email').bind(h,Date.now()).first()
  if(!claimed)return loginPage(mode,'El enlace ya fue utilizado.',403)
  await db.batch([db.prepare('INSERT INTO auth_accounts(email,password_hash) VALUES(?,?) ON CONFLICT(email) DO UPDATE SET password_hash=excluded.password_hash,must_change=0').bind(claimed.email,passwordHash),db.prepare('DELETE FROM auth_sessions WHERE email=?').bind(claimed.email),db.prepare('DELETE FROM auth_backup_codes WHERE email=?').bind(claimed.email)])
  const secret=randomToken()
  await db.prepare('INSERT INTO auth_sessions VALUES(?,?,?)').bind(await sha(secret),claimed.email,Date.now()+12*3600000).run()
  return redirectAuth('/admin',authCookie(secret,12*3600))
 }
 if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||email.length>180)return loginPage(mode,'Correo o contraseña incorrectos.',403)
 const account=await db.prepare('SELECT password_hash,must_change FROM auth_accounts WHERE email=?').bind(email).first()
 const submitted=mode==='first-login'?String(form.get('temporary')||''):pass
 if(!passwordOK(submitted)||!await checkPassword(submitted,account?.password_hash,env.AUTH_PEPPER)||!await permitted(email,env))return loginPage(mode,'Correo o contraseña incorrectos.',403)
 if(mode==='first-login'){
  if(!account.must_change||ownEmails(env).includes(email)||pass===submitted)return loginPage(mode,'Usa una contraseña nueva, distinta a la temporal.',403)
  const changed=await db.prepare('UPDATE auth_accounts SET password_hash=?,must_change=0 WHERE email=? AND password_hash=? AND must_change=1').bind(await passHash(pass,env.AUTH_PEPPER),email,account.password_hash).run()
  if(!changed.meta.changes)return loginPage(mode,'La clave temporal ya se utilizó.',409)
 }else if(account.must_change)return redirectAuth('/first-login')
 const secret=randomToken(),age=sessionSeconds(form.get('remember')==='yes')
 await db.batch([db.prepare('DELETE FROM auth_sessions WHERE expires<=?').bind(Date.now()),db.prepare('INSERT INTO auth_sessions VALUES(?,?,?)').bind(await sha(secret),email,Date.now()+age*1000),db.prepare('DELETE FROM auth_attempts WHERE expires<=?').bind(Date.now())])
 return redirectAuth('/admin',authCookie(secret,age))
}
async function makeInvite(env,who,origin){
 if(!await permitted(who,env))throw Error('Registra primero al empleado en Usuarios y roles.')
 const token=randomToken()
 await env.DB.prepare('INSERT INTO auth_invites VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET token_hash=excluded.token_hash,expires=excluded.expires').bind(await sha(token),who,Date.now()+24*3600000).run()
 return {url:origin+'/activate?key='+token,expiresHours:24}
}
