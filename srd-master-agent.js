/* SRD Master Agent Core — Phase 1: deterministic local MVP; no external AI/API calls. */
(() => {
  'use strict';
  const KEY_PREFIX='srd_master_agent_tasks_v1:';
  const $=id=>document.getElementById(id);
  const state={userId:null,tasks:[]};
  const isAdmin=p=>String(p?.role||'').trim().toLowerCase()==='admin';
  const storageKey=()=>KEY_PREFIX+(state.userId||'unassigned');
  function setStatus(message,error=false){const n=$('srdAiStatus');if(n){n.textContent=message;n.dataset.state=error?'error':'ok';}}
  function loadTasks(){try{const v=JSON.parse(localStorage.getItem(storageKey())||'[]');state.tasks=Array.isArray(v)?v:[];}catch(_){state.tasks=[];}}
  function saveTasks(){try{localStorage.setItem(storageKey(),JSON.stringify(state.tasks));return true;}catch(e){setStatus('इस फोन में Task save नहीं हुआ: '+(e?.message||'Storage full'),true);return false;}}
  function classify(t){const s=t.toLowerCase();if(/lead|customer|follow.?up|site visit|booking|sales|ग्राहक|लीड|फॉलो|बुकिंग|विजिट/.test(s))return'Sales';if(/poster|campaign|marketing|social|youtube|instagram|facebook|प्रचार|मार्केटिंग/.test(s))return'Marketing';if(/staff|employee|attendance|leave|team|hr|कर्मचारी|उपस्थिति|छुट्टी/.test(s))return'HR';if(/payment|commission|invoice|account|बकाया|पेमेंट|कमीशन|हिसाब/.test(s))return'Accounts';if(/bug|code|build|apk|deploy|coding|कोड|ऐप|एप/.test(s))return'Technology';if(/security|audit|permission|rls|सुरक्षा|जाँच/.test(s))return'Security';return'General';}
  function priority(t){return/urgent|today|immediately|critical|तुरंत|आज ही|अति आवश्यक/i.test(t)?'High':/soon|tomorrow|जल्दी|कल/i.test(t)?'Medium':'Normal';}
  function needsApproval(t){return/delete|remove|refund|payment|transfer|publish|send to customer|change password|role|permission|production|deploy|मिटा|हटाना|भुगतान|ट्रांसफर|भेजना|पासवर्ड|भूमिका|प्रोडक्शन/i.test(t);}
  function makeTask(title){return{id:crypto.randomUUID?crypto.randomUUID():'task-'+Date.now(),title:title.trim().slice(0,240),department:classify(title),priority:priority(title),status:'Queued',approvalRequired:needsApproval(title),createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),createdBy:state.userId};}
  function renderTasks(){const list=$('srdAiTaskList'),count=$('srdAiTaskCount');if(!list)return;if(count)count.textContent=String(state.tasks.length);list.replaceChildren();if(!state.tasks.length){const p=document.createElement('p');p.className='srd-ai-muted';p.textContent='अभी कोई Task नहीं है। ऊपर पहला निर्देश लिखें।';list.append(p);return;}
    [...state.tasks].reverse().forEach(task=>{const card=document.createElement('article');card.className='srd-ai-task';const head=document.createElement('div');head.className='srd-ai-task-head';const title=document.createElement('strong');title.textContent=task.title;const chip=document.createElement('span');chip.className='srd-ai-chip';chip.textContent=task.status;head.append(title,chip);const meta=document.createElement('p');meta.className='srd-ai-muted';meta.textContent=task.department+' · '+task.priority+(task.approvalRequired?' · Admin approval जरूरी':' · Planning task');const actions=document.createElement('div');actions.className='srd-ai-actions';const next=document.createElement('button');next.type='button';next.className='tiny secondary';next.textContent=task.status==='Queued'?'Start':task.status==='In Progress'?'Complete':'Reopen';next.addEventListener('click',()=>{task.status=task.status==='Queued'?'In Progress':task.status==='In Progress'?'Completed':'Queued';task.updatedAt=new Date().toISOString();if(saveTasks()){renderTasks();setStatus('Task status अपडेट हो गया।');}});const remove=document.createElement('button');remove.type='button';remove.className='tiny danger';remove.textContent='Remove';remove.addEventListener('click',()=>{state.tasks=state.tasks.filter(x=>x.id!==task.id);if(saveTasks()){renderTasks();setStatus('Task list से item हटाया गया।');}});actions.append(next,remove);card.append(head,meta,actions);list.append(card);});
  }
  function analyzeCrm(){if(!window.srCloudReady||!window.srCloudFullyHydrated||!window.srDb){setStatus('Cloud Sync का पूरा data load अभी बाकी है। पूरा होने के बाद दोबारा प्रयास करें।',true);return;}const db=window.srDb;const count=k=>Array.isArray(db[k])?db[k].length:0;const today=new Date().toISOString().slice(0,10);const due=(Array.isArray(db.followups)?db.followups:[]).filter(x=>String(x.when||'').slice(0,10)<=today&&!x.calledAt).length;const summary=['Read-only CRM Snapshot','Leads: '+count('leads'),'Follow-ups: '+count('followups')+' (आज/लंबित बिना call: '+due+')','Site Visits: '+count('visits'),'Bookings: '+count('bookings'),'Partners: '+count('partners'),'Payments: '+count('payments'),'','ये आँकड़े authenticated Supabase से आए RLS-filtered records के इस फोन वाले cache से हैं। सभी cloud pages load होने के बाद ही यह snapshot बनता है।'].join('\n');const out=$('srdAiAnalysis');if(out)out.textContent=summary;setStatus('Read-only analysis तैयार है। कोई CRM रिकॉर्ड नहीं बदला गया।');}
  async function checkLocalModelCapability(){
    const out=$('srdAiModelStatus');
    if(!out)return;
    out.textContent='फोन की local AI compatibility जाँची जा रही है…';
    const secure=window.isSecureContext===true;
    const gpu=!!navigator.gpu;
    if(!secure||!gpu){out.textContent='इस app context में WebGPU उपलब्ध नहीं है। अभी फोन पर local WebLLM model चलाने की पुष्टि नहीं हुई। कोई model डाउनलोड नहीं हुआ और कोई data बाहर नहीं भेजा गया।';return;}
    try{
      const adapter=await navigator.gpu.requestAdapter();
      if(!adapter){out.textContent='WebGPU API मिली, लेकिन GPU adapter उपलब्ध नहीं है। Local model support अभी confirm नहीं है।';return;}
      const info=adapter.info||{};
      out.textContent='WebGPU adapter उपलब्ध है ('+[info.vendor,info.architecture].filter(Boolean).join(' / ')+')। यह केवल शुरुआती compatibility check है; model size, memory और speed का परीक्षण बाकी है। कोई model डाउनलोड नहीं हुआ।';
    }catch(error){out.textContent='WebGPU check असफल: '+(error?.message||'GPU adapter unavailable')+'. कोई model डाउनलोड नहीं हुआ।';}
  }
  async function runOpenAi(){
    const input=$('srdOpenAiPrompt'),out=$('srdOpenAiOutput'),button=$('srdOpenAiRun');
    const prompt=input?.value.trim()||'';
    if(!state.userId||!prompt||!window.srSupabase){if(out)out.textContent='पहले Admin Login करें और निर्देश लिखें।';return;}
    button.disabled=true;button.textContent='जवाब आ रहा है…';
    if(out)out.textContent='सुरक्षित server connection जाँचा जा रहा है…';
    try{
      const {data,error}=await window.srSupabase.functions.invoke('srd-openai-assistant',{body:{prompt}});
      if(error)throw error;
      if(data?.error)throw new Error(data.error);
      if(out)out.textContent=data?.output||'मॉडल से कोई text response नहीं मिला।';
      setStatus('ChatGPT API से जवाब मिला। CRM में कोई बदलाव नहीं किया गया।');
    }catch(error){
      const status=error?.context?.status;
      const detail=error?.message||String(error);
      if(out)out.textContent=status===404
        ?'OpenAI Edge Function अभी Supabase पर deploy नहीं है।'
        :status===503
          ?'OpenAI API अभी server पर बंद है या configuration अधूरी है। कोई billable request नहीं हुई।'
          :'ChatGPT API उपलब्ध नहीं: '+detail;
      setStatus('ChatGPT API अभी सक्रिय नहीं है। कोई CRM बदलाव नहीं हुआ।',true);
    }finally{button.disabled=!state.userId;button.textContent='ChatGPT से पूछें';}
  }
  function disable(){state.userId=null;state.tasks=[];const openAiButton=$('srdOpenAiRun');if(openAiButton)openAiButton.disabled=true;const tab=document.querySelector('[data-tab="master-ai"]'),section=$('master-ai');if(tab)tab.hidden=true;if(section)section.hidden=true;}
  function enable(profile){if(!isAdmin(profile)){disable();return;}state.userId=profile.id;loadTasks();const openAiButton=$('srdOpenAiRun');if(openAiButton)openAiButton.disabled=false;const tab=document.querySelector('[data-tab="master-ai"]'),section=$('master-ai');if(tab)tab.hidden=false;if(section)section.hidden=false;renderTasks();setStatus('Master Agent तैयार है। यह अभी नियम-आधारित MVP है; बाहरी AI model जुड़ा नहीं है।');}
  function init(){const form=$('srdAiTaskForm');if(form)form.addEventListener('submit',e=>{e.preventDefault();const input=$('srdAiTaskInput'),title=input?.value.trim()||'';if(!title)return;state.tasks.push(makeTask(title));if(saveTasks()){input.value='';renderTasks();setStatus('निर्देश '+state.tasks[state.tasks.length-1].department+' विभाग के Task में बदला गया। कोई बाहरी कार्रवाई नहीं हुई।');}});$('srdAiAnalyze')?.addEventListener('click',analyzeCrm);$('srdAiModelCheck')?.addEventListener('click',checkLocalModelCapability);$('srdOpenAiRun')?.addEventListener('click',runOpenAi);window.addEventListener('sr-auth-ready',e=>enable(e.detail?.profile||window.srCurrentProfile));window.addEventListener('sr-auth-logout',disable);window.addEventListener('sr-cloud-ready',()=>setStatus('सुरक्षित Cloud Sync उपलब्ध है। CRM analysis चलाया जा सकता है।'));if(window.srCurrentProfile)enable(window.srCurrentProfile);}
  window.srMasterAgent=Object.freeze({version:'0.1.0-mvp',getStatus:()=>({enabled:!!state.userId,taskCount:state.tasks.length,mode:'deterministic-local-no-external-model'}),addTask:title=>{if(!state.userId||!String(title||'').trim())return false;state.tasks.push(makeTask(String(title)));return saveTasks();},analyzeCrm});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
