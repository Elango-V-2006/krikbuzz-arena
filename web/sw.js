const cacheName='arena-1'
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(['/','/arena.css','/match.js','/mark.svg','/manifest.webmanifest']))))
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url)
  if(u.origin!==location.origin||u.pathname.startsWith('/api/')||e.request.method!=='GET')return
  e.respondWith(fetch(e.request).catch(()=>caches.match(e.request,{ignoreSearch:true})))
})
