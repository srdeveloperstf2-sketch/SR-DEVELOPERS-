const C='sr-crm-v52';
const ASSETS=['./','./index.html','./styles.css','./crm-premium.css?v=20261214-module1','./staff-control.css','./staff-control.js','./partner-admin.js','./cloud-sync.js?v=20261213-refresh2','./auth.js?v=20261213-refresh2','./status-badges.js?v=20261214-1','./app.js?v=20261214-status1','./emi.js','./manifest.webmanifest','./icon.svg','./assets/sr-developers-logo.svg','./notifications.js','./fcm-config-status.js?v=20261213-fcm1','./push-client.js','./crm-insights.js','./crm-refresh.js?v=20261213-syncstatus1','./partner.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  const isAppAsset=u.origin===self.location.origin&&(/\.(?:html|js|css|svg)$/.test(u.pathname));
  if(e.request.method!=='GET')return;
  if(isAppAsset){
    e.respondWith(fetch(e.request).then(response=>{
      if(response&&response.ok){const copy=response.clone();caches.open(C).then(cache=>cache.put(e.request,copy));}
      return response;
    }).catch(()=>caches.match(e.request).then(cached=>cached||caches.match('./index.html'))));
  }else{
    e.respondWith(caches.match(e.request).then(cached=>cached||fetch(e.request)));
  }
});
