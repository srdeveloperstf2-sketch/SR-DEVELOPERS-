/* S.R. Developers CRM — explicit safe refresh + connection indicator */
(()=>{
 'use strict';
 const byId=id=>document.getElementById(id);
 const status=byId('syncStatus'),button=byId('appRefresh');
 const setStatus=()=>{
  if(!status)return;
  const online=navigator.onLine;
  status.textContent=online?'Online':'Offline';
  status.classList.toggle('offline',!online);
  status.title=online?'Internet connection detected':'No internet connection detected';
 };
 window.srRefreshApp=()=>{
  if(!navigator.onLine){
   alert('इंटरनेट कनेक्शन उपलब्ध नहीं है। नेटवर्क चालू करके फिर Refresh करें।');
   return;
  }
  const ok=window.confirm('CRM को नए सिरे से लोड करें? अभी भरे जा रहे लेकिन Save न किए गए फॉर्म डेटा मिट सकते हैं।');
  if(!ok)return;
  if(button){button.disabled=true;button.textContent='↻ Loading…';}
  try{
   const url=new URL(window.location.href);
   url.searchParams.set('sr_refresh',String(Date.now()));
   window.location.replace(url.toString());
  }catch(_){window.location.reload();}
 };
 if(button)button.addEventListener('click',window.srRefreshApp);
 window.addEventListener('online',setStatus);
 window.addEventListener('offline',setStatus);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)setStatus()});
 setStatus();
})();
