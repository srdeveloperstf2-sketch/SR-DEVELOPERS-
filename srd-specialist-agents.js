/* SRD Specialist Agents — Sales and Marketing, read-only and Admin-only. */
(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  let profile=null;
  const isAdmin=p=>String(p?.role||'').trim().toLowerCase()==='admin';
  const safeDb=()=>profile&&isAdmin(profile)&&window.srCloudReady&&window.srCloudFullyHydrated&&window.srDb?window.srDb:null;
  const arr=(db,key)=>Array.isArray(db?.[key])?db[key]:[];
  const today=()=>new Date().toISOString().slice(0,10);
  const dueSummary=db=>{
    const now=today(), leads=new Map(arr(db,'leads').map(x=>[x.id,x]));
    let pending=0,overdue=0,todayCount=0,unlinked=0;
    for(const item of arr(db,'followups')){
      if(item.calledAt)continue;
      if(!leads.has(item.lead)){unlinked++;continue;}
      const day=String(item.when||'').slice(0,10);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(day))continue;
      if(day<=now){pending++;if(day<now)overdue++;else todayCount++;}
    }
    return{pending,overdue,today:todayCount,unlinked,leadCount:leads.size,visits:arr(db,'visits').length,bookings:arr(db,'bookings').length};
  };
  function sales(){
    const db=safeDb();if(!db)return{ok:false,message:'Cloud Sync का पूरा data load अभी बाकी है। कोई CRM डेटा नहीं पढ़ा गया।'};
    const x=dueSummary(db);
    const summary=['SRD Sales Agent — सुरक्षित सारांश','कुल visible Leads: '+x.leadCount,'आज/पिछड़े pending follow-ups: '+x.pending,'Overdue follow-ups: '+x.overdue,'आज के follow-ups: '+x.today,'Site Visits रिकॉर्ड: '+x.visits,'Bookings रिकॉर्ड: '+x.bookings,'अधूरे/बिना Lead वाले follow-ups: '+x.unlinked,'','यह केवल logged-in Admin को RLS-filtered CRM cache से aggregate counts दिखाता है। कोई ग्राहक नाम/फोन प्रदर्शित नहीं होता।'].join('\n');
    const out=$('srdSalesOutput');if(out)out.textContent=summary;
    return{ok:true,summary,metrics:x};
  }
  function marketing(){
    const db=safeDb();if(!db)return{ok:false,message:'Cloud Sync पूरा नहीं हुआ। कोई CRM डेटा नहीं पढ़ा गया।'};
    const leads=arr(db,'leads'), groups=new Map();
    for(const lead of leads){const p=String(lead.project||'Unassigned');groups.set(p,(groups.get(p)||0)+1);}
    const ranking=[...groups.entries()].sort((a,b)=>b[1]-a[1]).slice(0,8);
    const lines=['SRD Marketing Agent — सुरक्षित अवसर रिपोर्ट','Project-wise visible lead counts:'];
    if(!ranking.length)lines.push('अभी कोई visible project lead नहीं है।');
    ranking.forEach(([project,count],i)=>lines.push((i+1)+'. '+project+' — '+count+' leads'));
    lines.push('','Campaign direction: हर project के लिए verified location/connectivity/legal/amenities facts की approval के बाद अलग WhatsApp creative बनाएं।','किसी भी unverified price, possession, return, approval या connectivity claim को स्वतः publish नहीं किया जाएगा।');
    const summary=lines.join('\n'),out=$('srdMarketingOutput');if(out)out.textContent=summary;
    return{ok:true,summary,projects:ranking};
  }
  function task(text){if(!profile||!isAdmin(profile)||!window.srMasterAgent)return false;return window.srMasterAgent.addTask(text);}
  function render(){const salesBtn=$('srdSalesTask'),marketingBtn=$('srdMarketingTask');if(salesBtn)salesBtn.disabled=!profile||!isAdmin(profile);if(marketingBtn)marketingBtn.disabled=!profile||!isAdmin(profile);}
  function init(){
    $('srdSalesRun')?.addEventListener('click',()=>{const r=sales();if(!r.ok){const o=$('srdSalesOutput');if(o)o.textContent=r.message;}});
    $('srdMarketingRun')?.addEventListener('click',()=>{const r=marketing();if(!r.ok){const o=$('srdMarketingOutput');if(o)o.textContent=r.message;}});
    $('srdSalesTask')?.addEventListener('click',()=>{const r=sales();if(r.ok&&task('Sales Agent: '+r.metrics.overdue+' overdue and '+r.metrics.today+' due today follow-ups की सुरक्षित review और assignment plan तैयार करें।'))$('srdSalesTaskStatus').textContent='Sales review Task Master Queue में जोड़ दिया गया।';});
    $('srdMarketingTask')?.addEventListener('click',()=>{const r=marketing();if(r.ok&&task('Marketing Agent: verified facts approval के बाद project-wise campaign calendar और WhatsApp creative briefs तैयार करें।'))$('srdMarketingTaskStatus').textContent='Marketing planning Task Master Queue में जोड़ दिया गया।';});
    window.addEventListener('sr-auth-ready',e=>{profile=e.detail?.profile||window.srCurrentProfile;render();});
    window.addEventListener('sr-auth-logout',()=>{profile=null;render();});
    window.addEventListener('sr-cloud-ready',()=>{if(profile&&isAdmin(profile))render();});
    window.addEventListener('sr-cloud-background-complete',()=>{if(profile&&isAdmin(profile))render();});
    if(window.srCurrentProfile){profile=window.srCurrentProfile;render();}
  }
  window.srSpecialistAgents=Object.freeze({sales,marketing});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
