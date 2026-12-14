(() => {
  const $ = id => document.getElementById(id);
  const panel = $('staffControl');
  if (!panel) return;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const DESIGNATIONS = [
    {value:'Admin / Super Admin', role:'admin', level:0},
    {value:'Senior General Manager', role:'manager', level:1},
    {value:'General Manager', role:'manager', level:2},
    {value:'AGM – Assistant General Manager', role:'manager', level:3},
    {value:'Senior Manager', role:'manager', level:4},
    {value:'Manager', role:'manager', level:5},
    {value:'Team Leader', role:'team_leader', level:6},
    {value:'Executive / Sales Executive', role:'sales_executive', level:7}
  ];
  const designationOf = p => p?.designation || ({admin:'Admin / Super Admin',manager:'Manager',team_leader:'Team Leader',sales_executive:'Executive / Sales Executive'}[p?.role] || 'Executive / Sales Executive');
  const designationMeta = value => DESIGNATIONS.find(d=>d.value===value) || DESIGNATIONS[7];
  const roleLabel = role => ({admin:'Admin / Super Admin',manager:'Management',team_leader:'Team Leader',sales_executive:'Executive / Sales Executive'}[role] || role || '—');
  const today = () => { const d=new Date(); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'); };
  const dateLabel = value => value ? new Date(value+'T00:00:00').toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'}) : '—';
  let client=null, me=null, profiles=[], attendance=[], leaves=[], records=[];
  const status = (msg,error=false) => { const el=$('scStatus'); if(el){el.textContent=msg;el.classList.toggle('error',error);} };
  const canAdmin = () => me?.role==='admin';
  const canReview = () => ['admin','manager','team_leader'].includes(me?.role);
  const activeProfiles = () => profiles.filter(p=>p.is_active);
  function navVisibility(){
    const tabs=document.querySelector('#tabs');
    let b=tabs.querySelector('[data-tab="staffControl"]');
    if(!b){b=document.createElement('button');b.type='button';b.dataset.tab='staffControl';b.textContent='Staff Control';tabs.appendChild(b);}
    b.hidden=false;
    b.onclick=()=>{document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id==='staffControl'));document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x===b));window.scrollTo(0,0);refresh();};
    panel.hidden=false;
    panel.classList.toggle('sc-employee-view',!canReview());
    $('scMetrics').hidden=!canReview();
    $('scTeamPanel').hidden=!canReview();
    $('scReportPanel').hidden=!canReview();
    $('scAdminPanel').hidden=!canAdmin();
    $('scAdminNote').hidden=canReview();
    $('scAttendancePanel').hidden=false;
    $('scLeavePanel').hidden=false;
  }
  function renderTeam(){
    const visible=profiles;
    $('scTeamCount').textContent=visible.length;
    $('scActiveCount').textContent=visible.filter(p=>p.is_active).length;
    $('scManagerCount').textContent=visible.filter(p=>p.role==='manager').length;
    $('scExecCount').textContent=visible.filter(p=>p.role==='sales_executive').length;
    $('scTeamList').innerHTML=visible.map(p=>{
      const manager=visible.find(x=>x.id===p.manager_id)?.full_name||'—';
      const leader=visible.find(x=>x.id===p.team_leader_id)?.full_name||'—';
      const isSelf=p.id===me.id;
      const adminControls=canAdmin()?'<div class="sc-row-actions"><label>Designation / पद<select data-field="designation" data-id="'+p.id+'">'+DESIGNATIONS.map(d=>'<option value="'+esc(d.value)+'" '+(designationOf(p)===d.value?'selected':'')+'>'+esc(d.value)+'</option>').join('')+'</select></label><label>Reporting Manager<select data-field="manager_id" data-id="'+p.id+'"><option value="">None</option>'+profiles.filter(x=>x.is_active&&x.role==='manager'&&x.id!==p.id&&designationMeta(designationOf(x)).level<designationMeta(designationOf(p)).level).map(x=>'<option value="'+x.id+'" '+(p.manager_id===x.id?'selected':'')+'>'+esc(x.full_name)+' · '+esc(designationOf(x))+'</option>').join('')+'</select></label><label>Team Leader<select data-field="team_leader_id" data-id="'+p.id+'"><option value="">None</option>'+profiles.filter(x=>x.is_active&&x.role==='team_leader'&&x.id!==p.id).map(x=>'<option value="'+x.id+'" '+(p.team_leader_id===x.id?'selected':'')+'>'+esc(x.full_name)+'</option>').join('')+'</select></label><button class="tiny" data-save-profile="'+p.id+'">Save</button><button class="tiny '+(p.is_active?'danger':'secondary')+'" data-toggle-profile="'+p.id+'">'+(p.is_active?'Deactivate':'Activate')+'</button></div>':'';
      const credentials=canAdmin()?'<div class="sc-credentials"><b>Login Details</b><small>Employee ID: <strong>'+esc(p.employee_code||'अभी जारी नहीं')+'</strong></small><small>Mobile / Login Number: <strong>'+esc(p.phone||'नंबर दर्ज नहीं')+'</strong></small><small>Password: <strong>पुराना Password सुरक्षा के कारण नहीं दिखता</strong></small><div class="sc-row-actions"><button type="button" class="tiny secondary" data-reset-password="'+p.id+'">Reset Password</button></div><small id="sc-reset-result-'+p.id+'" aria-live="polite"></small></div>':'';
      return '<article class="sc-person"><div class="sc-avatar">'+esc((p.full_name||'S').trim().slice(0,1).toUpperCase())+'</div><div class="sc-person-main"><div class="sc-person-head"><b>'+esc(p.full_name)+'</b><span class="sc-chip '+(p.is_active?'good':'off')+'">'+(p.is_active?'Active':'Inactive')+'</span></div><small>Employee ID: <strong>'+esc(p.employee_code||'अभी जारी नहीं')+'</strong></small><small>'+esc(p.designation||roleLabel(p.role))+' · '+esc(p.phone||'Contact not added')+'</small><small>Manager: '+esc(manager)+' · Team Leader: '+esc(leader)+'</small>'+credentials+adminControls+'</div></article>';
    }).join('')||'<p class="muted">इस Login के लिए कोई टीम रिकॉर्ड उपलब्ध नहीं है।</p>';
    $('scTeamList').querySelectorAll('[data-reset-password]').forEach(btn=>btn.onclick=()=>resetStaffPassword(btn.dataset.resetPassword,btn));
    $('scTeamList').querySelectorAll('[data-save-profile]').forEach(btn=>btn.onclick=()=>saveProfile(btn.dataset.saveProfile,btn));
    $('scTeamList').querySelectorAll('[data-toggle-profile]').forEach(btn=>btn.onclick=()=>toggleProfile(btn.dataset.toggleProfile,btn));
  }
  async function resetStaffPassword(id,button){
    const target=profiles.find(p=>p.id===id);if(!target||!canAdmin())return;
    if(!confirm((target.full_name||'इस कर्मचारी')+' का Login Password बदलकर नया अस्थायी Password जारी करें? पुराना Password काम करना बंद कर देगा।'))return;
    button.disabled=true;button.textContent='बदल रहा है…';
    const out=$('sc-reset-result-'+id);if(out)out.textContent='सुरक्षित Reset किया जा रहा है…';
    try{
      const {data:sessionData,error:sessionError}=await client.auth.getSession();
      const token=sessionData?.session?.access_token;
      if(sessionError||!token)throw new Error('Admin Login session नहीं मिला। दोबारा Login करें।');
      const {data,error}=await client.functions.invoke('admin-reset-staff-password',{body:{userId:id}});
      if(error)throw error;
      if(!data?.temporaryPassword)throw new Error(data?.error||'Server ने नया Password नहीं लौटाया।');
      const result='नया अस्थायी Password: '+data.temporaryPassword+' · इसे अभी कॉपी करके कर्मचारी को निजी रूप से दें।';
      if(out)out.textContent=result;
      status('Password Reset हो गया। नया Password केवल अभी दिखाया गया है।');
      if(navigator.clipboard?.writeText){try{await navigator.clipboard.writeText(data.temporaryPassword);if(out)out.textContent+=' (Password clipboard में कॉपी हो गया)';}catch{}}
    }catch(err){
      const message=err?.context?.error||err?.message||String(err);
      if(out)out.textContent='Reset नहीं हुआ: '+message;
      status('Password Reset नहीं हुआ: '+message,true);
    }finally{button.disabled=false;button.textContent='Reset Password';}
  }
  async function saveProfile(id,button){
    const fields=[...$('scTeamList').querySelectorAll('[data-id="'+id+'"]')];
    const patch={};fields.forEach(el=>patch[el.dataset.field]=el.value||null);
    if(patch.designation){patch.role=designationMeta(patch.designation).role;}
    const current=profiles.find(p=>p.id===id);
    if(!current){status('कर्मचारी रिकॉर्ड नहीं मिला। Refresh करके दोबारा प्रयास करें।',true);return;}
    if(id===me.id&&patch.role!=='admin'){status('अपने Admin अधिकार स्वयं कम नहीं कर सकते।',true);return;}
    if(patch.role==='admin'&&id!==me.id&&!confirm('इस कर्मचारी को Admin अधिकार देना चाहते हैं? Admin को कंपनी के सभी रिकॉर्ड दिख सकते हैं।'))return;
    if(patch.role==='manager'){
      patch.team_leader_id=null;
      const level=designationMeta(patch.designation||designationOf(current)).level;
      if(level===0){patch.manager_id=null;}
      else if(!patch.manager_id||!profiles.some(p=>p.id===patch.manager_id&&p.is_active&&p.role==='manager'&&designationMeta(designationOf(p)).level<level)){
        status('इस पद के लिए ऊपर के स्तर का सक्रिय Reporting Manager चुनें।',true);return;
      }
    }
    if(patch.role==='team_leader'){
      patch.team_leader_id=null;
      if(patch.manager_id&&!profiles.some(p=>p.id===patch.manager_id&&p.role==='manager'&&p.is_active)){status('Team Leader का Reporting Manager केवल सक्रिय Manager हो सकता है।',true);return;}
    }
    if(patch.role==='sales_executive'){
      if(patch.manager_id&&!profiles.some(p=>p.id===patch.manager_id&&p.role==='manager'&&p.is_active)){status('चुना हुआ Manager सक्रिय Manager नहीं है।',true);return;}
      if(patch.team_leader_id&&!profiles.some(p=>p.id===patch.team_leader_id&&p.role==='team_leader'&&p.is_active)){status('चुना हुआ Team Leader सक्रिय Team Leader नहीं है।',true);return;}
      if(!patch.manager_id&&!patch.team_leader_id){status('Sales Executive के लिए Manager या Team Leader चुनना जरूरी है।',true);return;}
    }
    if(patch.manager_id&&patch.team_leader_id){
      const selectedLeader=profiles.find(p=>p.id===patch.team_leader_id);
      if(selectedLeader&&selectedLeader.manager_id&&selectedLeader.manager_id!==patch.manager_id){status('Sales Executive का Manager और Team Leader एक ही reporting hierarchy में होने चाहिए। पहले Team Leader का Manager मिलाएँ।',true);return;}
    }
    if(patch.manager_id===id||patch.team_leader_id===id){status('कर्मचारी स्वयं अपना Manager / Team Leader नहीं हो सकता।',true);return;}
    // Reject reporting cycles: the selected supervisor cannot be inside this employee's reporting subtree.
    const descendants=new Set(), stack=[id];
    while(stack.length){
      const parent=stack.pop();
      for(const child of profiles){
        if((child.manager_id===parent||child.team_leader_id===parent)&&!descendants.has(child.id)){
          descendants.add(child.id);stack.push(child.id);
        }
      }
    }
    if(patch.manager_id&&descendants.has(patch.manager_id)){status('Reporting cycle रोक दी गई: इस Manager को चुनने से hierarchy cycle बनती है।',true);return;}
    if(patch.team_leader_id&&descendants.has(patch.team_leader_id)){status('Reporting cycle रोक दी गई: इस Team Leader को चुनने से hierarchy cycle बनती है।',true);return;}
    button.disabled=true;
    const {error}=await client.from('profiles').update(patch).eq('id',id);
    button.disabled=false;
    if(error){status('Profile अपडेट नहीं हुई: '+error.message,true);return;}
    status('कर्मचारी की Role और Reporting Structure अपडेट हो गई।');
    await refresh();
  }
  async function toggleProfile(id,button){
    const p=profiles.find(x=>x.id===id);if(!p)return;
    if(id===me.id){status('आप अपना Admin Login यहाँ से बंद नहीं कर सकते।',true);return;}
    if(p.role==='admin'){status('Admin Account को Staff Control से disable/enable नहीं किया जा सकता।',true);return;}
    const next=!p.is_active;
    if(!confirm((next?'इस कर्मचारी का Login फिर से चालू':'इस कर्मचारी का Login बंद')+' करना चाहते हैं?'+(next?'\\nDeactivate होने पर password rotate हुआ था; नया password reset आवश्यक है.':'\\nDeactivate पर sign-in ban और password rotation लागू होगा.')))return;
    button.disabled=true;button.textContent='Security update हो रहा है…';
    try{
      const {data:sessionData,error:sessionError}=await client.auth.getSession();
      const session=sessionData?.session;
      if(sessionError||!session?.access_token)throw new Error('Admin session verify नहीं हुआ। फिर से Login करें।');
      const {data,error}=await client.functions.invoke('admin-toggle-staff-status',{
        body:{targetId:id,isActive:next},
        headers:{Authorization:'Bearer '+session.access_token}
      });
      if(error)throw new Error(error.message||'Security function request failed');
      if(data?.error)throw new Error(data.error);
      if(data?.success!==true)throw new Error(data?.warning||'Server से status confirmation नहीं मिला।');
      status(next?'कर्मचारी सक्रिय। नया password reset कराना जरूरी है।':'कर्मचारी inactive, Auth ban और password rotation लागू। पुराने JWT expiry तक मान्य हो सकते हैं, लेकिन inactive-profile RLS access रोकता है।');
      await refresh();
    }catch(err){status('Account security status update नहीं हुआ: '+(err?.message||String(err)),true);}
    finally{button.disabled=false;button.textContent='Status बदलें';}
  }
  function renderAttendance(){
    const own=attendance.filter(a=>a.user_id===me.id).sort((a,b)=>b.attendance_date.localeCompare(a.attendance_date));
    $('scAttendanceList').innerHTML=own.slice(0,10).map(a=>'<div class="sc-list-row"><div><b>'+dateLabel(a.attendance_date)+'</b><small>In: '+(a.check_in?new Date(a.check_in).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}):'—')+' · Out: '+(a.check_out?new Date(a.check_out).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}):'—')+'</small></div><span class="sc-chip '+(a.check_out?'good':'pending')+'">'+(a.check_out?'Complete':a.check_in?'Checked In':'—')+'</span></div>').join('')||'<p class="muted">अभी Attendance दर्ज नहीं है।</p>';
    const inToday=own.find(a=>a.attendance_date===today());
    $('scCheckIn').disabled=!!inToday?.check_in;
    $('scCheckOut').disabled=!inToday?.check_in||!!inToday?.check_out;
    $('scTodayAttendance').textContent=inToday?.check_out?'आज की Attendance पूरी है':inToday?.check_in?'आज Check-in दर्ज है':'आज अभी Check-in नहीं हुआ';
  }
  async function attendanceAction(kind){
    const now=new Date().toISOString(),day=today();
    const existing=attendance.find(a=>a.user_id===me.id&&a.attendance_date===day);
    let result;
    if(kind==='in'){
      if(existing?.check_in){status('आज का Check-in पहले से दर्ज है।',true);return;}
      result=await client.from('attendance').upsert({user_id:me.id,attendance_date:day,check_in:now},{onConflict:'user_id,attendance_date'});
    }else{
      if(!existing?.check_in||existing.check_out){status('Check-out से पहले आज Check-in जरूरी है।',true);return;}
      result=await client.from('attendance').update({check_out:now}).eq('user_id',me.id).eq('attendance_date',day);
    }
    if(result.error){status('Attendance सेव नहीं हुई: '+result.error.message,true);return;}
    status(kind==='in'?'आज का Check-in Cloud में सेव हो गया।':'आज का Check-out Cloud में सेव हो गया।');
    await refresh();
  }
  function renderLeaves(){
    $('scLeaveList').innerHTML=leaves.map(l=>{
      const who=profiles.find(p=>p.id===l.employee_id)?.full_name||(l.employee_id===me.id?'आप':'Team member');
      const review=canReview()&&l.status==='pending'&&l.employee_id!==me.id?'<div class="sc-row-actions"><button class="tiny" data-leave-action="approved" data-leave-id="'+l.id+'">Approve</button><button class="tiny danger" data-leave-action="rejected" data-leave-id="'+l.id+'">Reject</button></div>':'';
      return '<article class="sc-leave"><div class="sc-person-head"><b>'+esc(who)+'</b><span class="sc-chip '+(l.status==='approved'?'good':l.status==='rejected'?'off':'pending')+'">'+esc(l.status.toUpperCase())+'</span></div><small>'+esc(l.leave_type)+' · '+dateLabel(l.start_date)+' – '+dateLabel(l.end_date)+'</small><p>'+esc(l.reason)+'</p>'+review+'</article>';
    }).join('')||'<p class="muted">अभी Leave Request नहीं है।</p>';
    $('scLeaveList').querySelectorAll('[data-leave-action]').forEach(btn=>btn.onclick=()=>reviewLeave(btn.dataset.leaveId,btn.dataset.leaveAction,btn));
  }
  async function reviewLeave(id,next,button){
    if(!confirm('इस Leave Request को '+(next==='approved'?'Approve':'Reject')+' करना चाहते हैं?'))return;
    button.disabled=true;
    const {error}=await client.from('leave_requests').update({status:next,reviewed_by:me.id,reviewed_at:new Date().toISOString()}).eq('id',id).eq('status','pending');
    button.disabled=false;
    if(error){status('Leave update नहीं हुई: '+error.message,true);return;}
    status('Leave Request '+next+' कर दी गई।');await refresh();
  }
  function renderReport(){
    const counts=new Map();
    for(const p of profiles)counts.set(p.id,{name:p.full_name,employee_code:p.employee_code,role:p.role,designation:p.designation,employee_code:p.employee_code,leads:0,followups:0,visits:0,bookings:0,attendance:0});
    for(const r of records){
      const owner=r.owner_id||r.created_by;const c=counts.get(owner);if(!c)continue;
      if(r.record_type==='lead')c.leads++;
      if(r.record_type==='followup')c.followups++;
      if(r.record_type==='visit')c.visits++;
      if(r.record_type==='booking')c.bookings++;
    }
    for(const a of attendance){const c=counts.get(a.user_id);if(c)c.attendance++;}
    $('scReportTable').innerHTML=[...counts.values()].sort((a,b)=>b.bookings-a.bookings||b.leads-a.leads).map(c=>'<tr><td>'+esc(c.name)+'</td><td>'+esc(c.employee_code||'—')+'</td><td>'+esc(c.designation||roleLabel(c.role))+'</td><td>'+c.leads+'</td><td>'+c.followups+'</td><td>'+c.visits+'</td><td>'+c.bookings+'</td><td>'+c.attendance+'</td></tr>').join('')||'<tr><td colspan="7">रिपोर्ट डेटा उपलब्ध नहीं है।</td></tr>';
    $('scReportHint').textContent='रिपोर्ट उपलब्ध Cloud Records और आपकी Role Permission के अनुसार दिखाई गई है।';
  }
  async function refresh(){
    if(!client||!me)return;
    status('Staff Control का डेटा लोड हो रहा है…');
    const [p,a,l]=await Promise.all([
      client.from('profiles').select('id,employee_code,full_name,role,designation,phone,manager_id,team_leader_id,is_active,created_at').order('full_name'),
      client.from('attendance').select('id,user_id,attendance_date,check_in,check_out').order('attendance_date',{ascending:false}).limit(500),
      client.from('leave_requests').select('*').order('created_at',{ascending:false}).limit(200)
    ]);
    if(p.error){status('Team data नहीं खुला: '+p.error.message,true);return;}
    profiles=p.data||[];attendance=a.data||[];leaves=l.data||[];
    // Load report records in pages so Staff Control does not silently undercount above 2,000 records.
    records=[];
    let from=0, pageSize=1000;
    while(true){
      const {data:page,error}=await client.from('crm_records').select('id,record_type,owner_id,created_by,updated_at').range(from,from+pageSize-1);
      if(error){status('CRM रिपोर्ट डेटा नहीं खुला: '+error.message,true);records=[];break;}
      records.push(...(page||[]));
      if((page||[]).length<pageSize)break;
      from+=pageSize;
    }
    if(a.error)status('Attendance table उपलब्ध नहीं: '+a.error.message,true);
    if(l.error)status('Leave Requests migration अभी लागू नहीं हुई: '+l.error.message,true);
    renderTeam();renderAttendance();renderLeaves();renderReport();
    if(!a.error&&!l.error)status('Staff Control अपडेट है · '+profiles.length+' visible profiles');
  }
  $('scLeaveStart').value=today();$('scLeaveEnd').value=today();
  window.srStaffControlRefresh=refresh;
  $('scCheckIn').onclick=()=>attendanceAction('in');
  $('scCheckOut').onclick=()=>attendanceAction('out');
  $('scLeaveForm').onsubmit=async e=>{
    e.preventDefault();
    const start=$('scLeaveStart').value,end=$('scLeaveEnd').value;
    if(end<start){status('Leave की समाप्ति तारीख शुरुआत से पहले नहीं हो सकती।',true);return;}
    const {error}=await client.from('leave_requests').insert({employee_id:me.id,leave_type:$('scLeaveType').value,start_date:start,end_date:end,reason:$('scLeaveReason').value.trim(),status:'pending'});
    if(error){status('Leave Request सेव नहीं हुई: '+error.message,true);return;}
    e.target.reset();$('scLeaveStart').value=today();$('scLeaveEnd').value=today();status('Leave Request Manager / Admin को भेज दी गई।');await refresh();
  };
  async function boot(){
    client=window.srSupabase;me=window.srCurrentProfile;
    if(!client||!me)return;
    navVisibility();await refresh();
  }
  window.addEventListener('sr-auth-ready',boot);
  window.addEventListener('sr-cloud-ready',()=>{if(me)refresh();});
  window.addEventListener('sr-auth-logout',()=>{me=null;profiles=[];attendance=[];leaves=[];records=[];panel.hidden=true;});
  if(window.srCurrentProfile)setTimeout(boot,0);
})();
