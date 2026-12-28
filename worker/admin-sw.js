self.addEventListener('push',event=>{
 let payload
 try{payload=event.data?.json()}catch{return}
 if(!payload?.title)return
 event.waitUntil(self.registration.showNotification(payload.title,{
  body:payload.body,
  icon:'/app-icon-192.png',
  badge:'/app-icon-192.png',
  data:{target:payload.target},
 }))
})
self.addEventListener('notificationclick',event=>{
 event.notification.close()
 const path=event.notification.data?.target
 const allowed=['/admin','/admin#chat','/admin#web-orders','/admin#avisos','/admin#tasks','/','/?chat=1']
 const target=new URL(allowed.includes(path)?path:'/',self.location.origin)
 const isAdmin=target.pathname==='/admin'
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true})
  const matching=windows.find(client=>{
   const url=new URL(client.url)
   if(url.origin!==target.origin)return false
   return isAdmin?url.pathname==='/admin':url.pathname==='/'||url.pathname==='/catalogo'||url.pathname.startsWith('/producto/')
  })
  if(matching){
   await matching.navigate(target.href)
   return matching.focus()
  }
  return self.clients.openWindow(target.href)
 })())
})
