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
 const target=new URL(['/','/admin','/admin#chat','/admin#web-orders','/admin#tasks'].includes(path)?path:'/admin',self.location.origin).href
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true})
  const admin=windows.find(client=>new URL(client.url).pathname===new URL(target).pathname)
  if(admin){await admin.navigate(target);return admin.focus()}
  return self.clients.openWindow(target)
 })())
})
