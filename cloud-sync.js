(() => {
  const types={leads:'lead',followups:'followup',visits:'visit',bookings:'booking',attendance:'attendance',callLogs:'call_log',inventory:'inventory',payments:'payment',partners:'partner',partnerPayouts:'partner_payout',messages:'message',resources:'resource'};
  const reverse=Object.fromEntries(Object.entries(types).map(([k,v])=>[v,k]));
  let client=null,user=null,profile=null,ready=false,queue=Promise.resolve(),profileByName=new Map(),accessibleOwnerIds=new Set(),tombstoneChannel=null,deletedLeadIds=new Set();
  const uuid=()=>crypto.randomUUID();
  function safeCacheSave(db){try{localStorage.setItem('srcrm_v11',JSON.stringify(db));return true;}catch(err){console.warn('CRM local cache save failed; cloud remains primary:',err);window.dispatchEvent(new CustomEvent('sr-local-storage-full'));return false;}}
  const normalize=(item)=>({...item,id:item.id||uuid()});
  // Child rows use lead_id in Supabase tables and may use lead in older local caches.
  const leadIdOf=item=>item?.lead_id||item?.lead||item?.leadId||null;
  const CHILD_KEYS=['followups','visits','bookings','callLogs'];
  function ownerFor(key,item,db){
    const byName=name=>profileByName.get(String(name||'').trim().toLowerCase());
    if(key==='leads') return item.owner_id||item.ownerId||byName(item.assigned)||user.id;
    if(CHILD_KEYS.includes(key)){
      const lead=(db.leads||[]).find(x=>x.id===leadIdOf(item));
      // Fail closed if a parent lead is not hydrated: do not silently reassign
      // child activity to the current user during background migration.
      return item.owner_id||item.ownerId||(lead?(lead.owner_id||lead.ownerId||byName(lead.assigned)):null)||null;
    }
    return item.owner_id||item.ownerId||user.id;
  }
  const isAdmin=()=>String(profile?.role||'').trim().toLowerCase()==='admin';
  const canWriteOwner=ownerId=>!!ownerId&&(isAdmin()||ownerId===user?.id||accessibleOwnerIds.has(ownerId));
  async function persist(db){
    if(!ready||!client||!user)return;
    const rows=[];
    for(const [key,type] of Object.entries(types)){
      for(const raw of (db[key]||[])){
        if(!raw.id)raw.id=uuid();
        const item=raw;
        // Tombstones are authoritative across every sync path, not only background migration.
        if(key==='leads'&&deletedLeadIds.has(item.id))continue;
        const ownerId=ownerFor(key,item,db);
        // Never try to upload another employee's locally cached records.
        // Supabase RLS allows only the signed-in user, Admin, or visible team owners.
        if(!canWriteOwner(ownerId))continue;
        if(item.created_by&&item.created_by!==user.id&&!isAdmin())continue;
        rows.push({id:item.id,record_type:type,payload:item,owner_id:ownerId,created_by:isAdmin()?(item.created_by||user.id):user.id,updated_at:new Date().toISOString()});
      }
    }
    if(!rows.length)return;
    // Keep the queue usable after a failed write, but never report a failed
    // cloud write as a successful sync to the caller.
    const task=queue.catch(()=>{}).then(async()=>{
      const {error}=await client.from('crm_records').upsert(rows,{onConflict:'id'});
      if(error)throw error;
      return {synced:rows.length};
    });
    queue=task;
    try {
      return await task;
    } catch(err) {
      console.error('CRM cloud sync:',err);
      window.dispatchEvent(new CustomEvent('sr-cloud-error',{detail:err?.message||String(err)}));
      throw err;
    }
  }
  const DELETE_QUEUE_KEY='srcrm_pending_cloud_deletes_v1';
  function readDeleteQueue(){try{return JSON.parse(localStorage.getItem(DELETE_QUEUE_KEY)||'[]')}catch(_){return []}}
  function writeDeleteQueue(items){localStorage.setItem(DELETE_QUEUE_KEY,JSON.stringify(items))}
  async function flushDeletes(){
    if(!ready||!client||!user)return;
    const pending=readDeleteQueue();
    if(!pending.length)return;
    const remaining=[];
    for(const item of pending){
      const type=types[item.key];
      if(!type||!item.id){remaining.push(item);const message='Invalid pending CRM delete entry retained for repair.';console.error(message,item);window.dispatchEvent(new CustomEvent('sr-cloud-error',{detail:message}));continue;}
      const result=item.key==='leads'
        ? await client.rpc('archive_crm_record',{p_record_id:item.id,p_record_type:type})
        : await client.from('crm_records').delete().eq('id',item.id).eq('record_type',type);
      if(result.error){remaining.push(item);console.error('CRM cloud delete/archive:',result.error.message);window.dispatchEvent(new CustomEvent('sr-cloud-error',{detail:'Cloud delete/archive failed: '+result.error.message}));continue;}
      if(item.key==='leads'&&!result.data){
        const [{data:tombstone,error:tombstoneError},{data:archived,error:archiveError}]=await Promise.all([
          client.from('crm_record_tombstones').select('record_id').eq('record_id',item.id).eq('record_type','lead').maybeSingle(),
          client.from('crm_deleted_records').select('archive_id').eq('record_id',item.id).eq('record_type','lead').limit(1)
        ]);
        if(tombstoneError||archiveError||!tombstone||!archived?.length){
          remaining.push(item);
          const message='Cloud archive was not confirmed for lead '+item.id+'; delete remains queued.';
          console.error(message,tombstoneError||archiveError||'No archive/tombstone found');
          window.dispatchEvent(new CustomEvent('sr-cloud-error',{detail:message}));
        }
      }
    }
    writeDeleteQueue(remaining);
    if(remaining.length)throw new Error('Some deleted records are waiting for cloud sync.');
    window.dispatchEvent(new CustomEvent('sr-cloud-delete-complete',{detail:{deleted:pending.length}}));
  }
  async function deleteRecord(key,id){
    if(!types[key]||!id)return;
    if(key==='leads'){
      // Hide immediately on this device and keep a durable local tombstone while offline.
      deletedLeadIds.add(id);
      const db=window.srDb||{};
      db.leads=(db.leads||[]).filter(x=>x.id!==id);
      for(const childKey of CHILD_KEYS)db[childKey]=(db[childKey]||[]).filter(x=>leadIdOf(x)!==id);
      safeCacheSave(db);
      try{const local=JSON.parse(localStorage.getItem('srcrm_local_lead_tombstones_v1')||'[]');if(!local.includes(id)){local.push(id);localStorage.setItem('srcrm_local_lead_tombstones_v1',JSON.stringify(local));}}catch(_){}
      window.srRender?.();
    }
    const pending=readDeleteQueue();
    if(!pending.some(x=>x.key===key&&x.id===id)){pending.push({key,id});writeDeleteQueue(pending);}
    if(!ready||!client||!user)return {queued:true};
    const task=queue.catch(()=>{}).then(flushDeletes);
    queue=task;
    return await task;
  }
  async function listArchivedLeads(){
    if(!ready||!client||!isAdmin())throw new Error('Admin access required');
    const all=[];const pageSize=500;let from=0;
    while(true){
      const {data,error}=await client.from('crm_deleted_records')
        .select('archive_id,record_id,payload,owner_id,created_by,deleted_by,deleted_at')
        .eq('record_type','lead').order('deleted_at',{ascending:false})
        .range(from,from+pageSize-1);
      if(error)throw error;
      const page=data||[];all.push(...page);
      if(page.length<pageSize)break;
      from+=pageSize;
    }
    return all;
  }
  async function restoreArchivedLead(archiveId){
    if(!ready||!client||!isAdmin())throw new Error('Admin access required');
    const {data,error}=await client.rpc('restore_crm_record',{p_archive_id:archiveId});
    if(error)throw error;
    return data;
  }
  async function init(supabase,userData,profileData){
    client=supabase;user=userData;profile=profileData;ready=false;
    window.srCloudReady=false;
    // Start independent login-critical reads together to avoid serial network round trips.
    // Do not defer the complete tombstone set: it must be authoritative before local sync.
    const [profilesResult,deletedFirst,first]=await Promise.all([
      client.from('profiles').select('id,employee_code,full_name,role,designation,manager_id,team_leader_id,is_active').eq('is_active',true),
      client.from('crm_record_tombstones').select('record_id,record_type').eq('record_type','lead').order('record_id',{ascending:true}).range(0,499),
      client.from('crm_records').select('id,record_type,payload,owner_id,created_by,updated_at').order('id',{ascending:true}).range(0,249)
    ]);
    const {data:profiles,error:profilesError}=profilesResult;
    if(profilesError) throw new Error('Staff directory load failed: '+profilesError.message);
    if(deletedFirst.error) throw new Error('Cloud deleted-lead state load failed: '+deletedFirst.error.message);
    if(first.error){console.error(first.error);throw new Error('Cloud data load failed: '+first.error.message)}
    profileByName=new Map((profiles||[]).map(p=>[String(p.full_name||'').trim().toLowerCase(),p.id]));
    window.srEmployeeDirectory=profiles||[];
    // Client writes are limited to self and the authenticated user's reporting tree.
    // Supabase RLS remains the authoritative access-control boundary.
    const currentRole=String(profile?.role||'').trim().toLowerCase().replace(/[\s-]+/g,'_');
    const allowed=new Set([user.id]);
    if(currentRole==='admin') (profiles||[]).forEach(p=>allowed.add(p.id));
    else {
      const visible=[...(profiles||[]),{...profile,id:user.id}];
      let changed=true;
      while(changed){
        changed=false;
        for(const p of visible){
          if(allowed.has(p.id))continue;
          const isTeamLeaderMember=currentRole==='team_leader'&&p.team_leader_id===user.id;
          const reportsToVisible=currentRole==='manager'&&(allowed.has(p.manager_id)||allowed.has(p.team_leader_id));
          if(isTeamLeaderMember||reportsToVisible){allowed.add(p.id);changed=true;}
        }
      }
    }
    accessibleOwnerIds=allowed;
    // Load the first page immediately; fetch additional pages only when needed.
    // This avoids a slow unbounded response while preserving every visible CRM record.
    // Keep the login-critical request deliberately small. The remaining records
    // are hydrated after the app is usable, so large CRM histories cannot block login.
    deletedLeadIds=new Set();
    try{for(const id of JSON.parse(localStorage.getItem('srcrm_local_lead_tombstones_v1')||'[]'))deletedLeadIds.add(id)}catch(_){}
    let deletedPage=deletedFirst.data||[];
    for(const item of deletedPage)if(item.record_id)deletedLeadIds.add(item.record_id);
    for(let from=500;deletedPage.length===500;from+=500){
      const next=await client.from('crm_record_tombstones').select('record_id,record_type')
        .eq('record_type','lead').order('record_id',{ascending:true}).range(from,from+499);
      if(next.error)throw new Error('Cloud deleted-lead state load failed: '+next.error.message);
      deletedPage=next.data||[];
      for(const item of deletedPage)if(item.record_id)deletedLeadIds.add(item.record_id);
    }
    const pageSize=250;
    const data=[...(first.data||[])];
    const hasMorePages=data.length===pageSize;
    // Recover safely if the app database was not attached to window before login.
    let db=window.srDb;
    if(!db || typeof db!=='object'){
      try { db=JSON.parse(localStorage.getItem('srcrm_v11')||'{}'); } catch (_) { db={}; }
    }
    if(!db || typeof db!=='object' || Array.isArray(db)) db={};
    for(const key of Object.keys(types)) if(!Array.isArray(db[key])) db[key]=[];
    window.srDb=db;
    const seen=new Set();
    // Build per-collection ID indexes once. Repeated Array.findIndex() made
    // cloud hydration quadratic as each employee's CRM history grew.
    const dbIndex=Object.fromEntries(Object.keys(types).map(key=>[
      key,new Map((db[key]||[]).map((item,index)=>[item.id,index]))
    ]));
    for(const row of (data||[])){
      const key=reverse[row.record_type];if(!key)continue;
      db[key]=db[key]||[];
      const payload={...row.payload,id:row.id,owner_id:row.owner_id,created_by:row.created_by};
      const idx=dbIndex[key].get(row.id);
      if(idx!==undefined)db[key][idx]=payload;
      else {dbIndex[key].set(row.id,db[key].length);db[key].push(payload);}
      seen.add(row.id);
    }
    for(const key of Object.keys(types))if(!Array.isArray(db[key]))db[key]=[];
    // Keep locally cached records from other reporting lines out of the active UI.
    // They are quarantined locally (not deleted) and restored automatically for Admin
    // or when the signed-in employee gains legitimate access later.
    const restricted=Array.isArray(db._restrictedCache)?db._restrictedCache:[];
    const restored=[];
    const visibleOwner=(key,item)=>{
      if(isAdmin())return true;
      if(item.created_by===user.id||item.createdById===user.id)return true;
      const byNameLocal=name=>profileByName.get(String(name||'').trim().toLowerCase());
      let owner=item.owner_id||item.ownerId||byNameLocal(item.assigned);
      if(!owner&&CHILD_KEYS.includes(key)){
        const lead=(db.leads||[]).find(x=>x.id===leadIdOf(item));
        owner=lead?.owner_id||lead?.ownerId||byNameLocal(lead?.assigned)||lead?.created_by;
      }
      return !!owner&&accessibleOwnerIds.has(owner);
    };
    for(const cached of restricted){
      if(types[cached.key]&&cached.item&&visibleOwner(cached.key,cached.item)){
        const list=db[cached.key]||(db[cached.key]=[]);
        if(!list.some(x=>x.id===cached.item.id))list.push(cached.item);
      } else restored.push(cached);
    }
    const nextRestricted=[];
    for(const key of Object.keys(types)){
      const keep=[];
      for(const item of db[key]){
        if(visibleOwner(key,item))keep.push(item);
        else nextRestricted.push({key,item});
      }
      db[key]=keep;
    }
    db._restrictedCache=[...restored,...nextRestricted];
    // Tombstones remove deleted leads from stale device caches before any background upsert.
    if(deletedLeadIds.size){
      db.leads=(db.leads||[]).filter(item=>!deletedLeadIds.has(item.id));
      const liveLeadIds=new Set(db.leads.map(item=>item.id));
      for(const key of CHILD_KEYS)db[key]=(db[key]||[]).filter(item=>liveLeadIds.has(leadIdOf(item)));
    }
    safeCacheSave(db);
    window.srCloudPersist=persist;window.srCloudDelete=deleteRecord;window.srCloudListArchivedLeads=listArchivedLeads;window.srCloudRestoreArchivedLead=restoreArchivedLead;ready=true;window.srCloudReady=true;
    try{
      if(tombstoneChannel)client.removeChannel(tombstoneChannel);
      tombstoneChannel=client.channel('srcrm-lead-tombstones-'+user.id)
        .on('postgres_changes',{event:'*',schema:'public',table:'crm_record_tombstones',filter:'record_type=eq.lead'},event=>{
          if(event?.eventType==='DELETE')return;
          const recordId=event?.new?.record_id||event?.old?.record_id;
          if(!recordId)return;
          db.leads=(db.leads||[]).filter(item=>item.id!==recordId);
          for(const key of ['followups','visits','bookings','callLogs'])db[key]=(db[key]||[]).filter(item=>item.lead!==recordId);
          safeCacheSave(db);
          window.srRender?.();
          window.dispatchEvent(new CustomEvent('sr-cloud-lead-archived',{detail:{recordId}}));
        }).subscribe();
    }catch(err){console.warn('Lead archive realtime listener unavailable; tombstones still sync on login:',err)}
    // Deletes and exact counts are useful but not required to open the CRM.
    // Run them after initialization so network latency cannot hold the login screen.
    setTimeout(async()=>{
      try{await flushDeletes()}catch(err){console.warn('Pending CRM deletes will retry:',err.message)}
      try{
        const {count,error:countError}=await client.from('crm_records').select('id',{count:'exact',head:true}).eq('record_type','lead');
        if(countError)throw countError;
        window.srCloudLeadCount=Number(count||0);
        window.dispatchEvent(new CustomEvent('sr-cloud-lead-count',{detail:{count:window.srCloudLeadCount}}));
      }catch(countErr){console.warn('Exact lead count unavailable; showing loaded count:',countErr.message)}
    },0);
    const loadedCount=data.length;
    // Do not hold the login screen open while uploading old local records.
    // Background migration is safe: only records owned by this user/Admin are queued.
    const backgroundUpload=async()=>{
      const missing=[];let skippedLocal=0;
      // The first login page contains only 250 rows. Do not treat every locally
      // cached row outside that page as missing: doing so re-upserts archived
      // leads and can resurrect records that the user deliberately deleted.
      const localIds=[...new Set(Object.keys(types).flatMap(key=>(db[key]||[]).map(item=>item?.id).filter(Boolean)))];
      const remoteIds=new Set(seen);
      for(let offset=0;offset<localIds.length;offset+=500){
        const batch=localIds.slice(offset,offset+500);
        const {data:existing,error:existingError}=await client.from('crm_records').select('id').in('id',batch);
        if(existingError)throw new Error('Existing CRM record check failed: '+existingError.message);
        for(const row of (existing||[]))remoteIds.add(row.id);
      }
      for(const [key,type] of Object.entries(types))for(const item of (db[key]||[])){
        if(!item?.id)continue;
        // A tombstone is authoritative. Never upload a stale local lead with
        // the same ID, even when it is absent from crm_records.
        if(key==='leads'&&deletedLeadIds.has(item.id)){skippedLocal++;continue;}
        if(remoteIds.has(item.id))continue;
        const ownerId=ownerFor(key,item,db);
        if(!canWriteOwner(ownerId)||(item.created_by&&item.created_by!==user.id&&!isAdmin())){skippedLocal++;continue;}
        missing.push({id:item.id,record_type:type,payload:item,owner_id:ownerId,created_by:user.id,updated_at:new Date().toISOString()});
      }
      for(let offset=0;offset<missing.length;offset+=250){
        const batch=missing.slice(offset,offset+250);
        const {error:upErr}=await client.from('crm_records').upsert(batch,{onConflict:'id'});
        if(upErr) throw new Error('Local records background upload failed: '+upErr.message);
      }
      window.dispatchEvent(new CustomEvent('sr-cloud-background-sync',{detail:{uploaded:missing.length,skippedLocal}}));
    };
    setTimeout(()=>backgroundUpload().catch(err=>{
      console.error('CRM background sync:',err);
      window.dispatchEvent(new CustomEvent('sr-cloud-error',{detail:err?.message||String(err)}));
    }),0);
    // Continue loading older pages without blocking login or the first screen.
    if(hasMorePages){
      setTimeout(async()=>{
        let from=pageSize, totalAdded=0;
        try{
          while(true){
            const {data:page,error}=await client.from('crm_records')
              .select('id,record_type,payload,owner_id,created_by,updated_at')
              .order('id',{ascending:true}).range(from,from+pageSize-1);
            if(error)throw new Error('Background cloud data load failed: '+error.message);
            for(const row of (page||[])){
              const key=reverse[row.record_type];if(!key)continue;
              const payload={...row.payload,id:row.id,owner_id:row.owner_id,created_by:row.created_by};
              if(!visibleOwner(key,payload)){
                const stash=db._restrictedCache||(db._restrictedCache=[]);
                if(!stash.some(x=>x.key===key&&x.item?.id===row.id))stash.push({key,item:payload});
                continue;
              }
              const idx=dbIndex[key].get(row.id);
              if(idx!==undefined)db[key][idx]=payload;
              else{dbIndex[key].set(row.id,db[key].length);db[key].push(payload);}
              totalAdded++;
            }
            safeCacheSave(db);
            window.srRender?.();
            window.dispatchEvent(new CustomEvent('sr-cloud-progress',{detail:{loaded:loadedCount+totalAdded,totalAdded}}));
            if((page||[]).length<pageSize)break;
            from+=pageSize;
            await new Promise(resolve=>setTimeout(resolve,0));
          }
          window.dispatchEvent(new CustomEvent('sr-cloud-background-complete',{detail:{loaded:loadedCount+totalAdded}}));
        }catch(err){
          console.error('CRM background hydration:',err);
          window.dispatchEvent(new CustomEvent('sr-cloud-error',{detail:err?.message||String(err)}));
        }
      },0);
    }
    window.srRender?.();
    window.dispatchEvent(new CustomEvent('sr-cloud-ready',{detail:{count:loadedCount,uploaded:0,skippedLocal:0,role:profile.role}}));
    return {loaded:loadedCount,uploaded:0,skippedLocal:0,backgroundLoading:hasMorePages};
  }

  let lastRefreshAt=new Date(0).toISOString(),refreshInFlight=null;
  const REFRESH_STATE_KEY='srcrm_last_refresh_v1';
  try{lastRefreshAt=localStorage.getItem(REFRESH_STATE_KEY)||lastRefreshAt}catch(_){}
  async function refreshFromCloud(){
    if(!ready||!client||!user)throw new Error('पहले सुरक्षित Login पूरा होना जरूरी है।');
    if(refreshInFlight)return refreshInFlight;
    refreshInFlight=(async()=>{
      const refreshStartedAt=new Date().toISOString();
      const db=window.srDb||{};
      const snapshot=new Map();
      for(const key of Object.keys(types))for(const item of (db[key]||[]))snapshot.set(key+':'+item.id,JSON.stringify(item));
      const progress=(phase,loaded,total)=>window.dispatchEvent(new CustomEvent('sr-cloud-refresh-progress',{detail:{phase,loaded,total}}));
      try{
        progress('deleted',0,0);
        const tombstones=new Set(deletedLeadIds);
        let from=0,page=[];
        do{
          const result=await client.from('crm_record_tombstones').select('record_id').eq('record_type','lead').order('record_id',{ascending:true}).range(from,from+499);
          if(result.error)throw new Error('Deleted Leads की सूची नहीं मिल सकी: '+result.error.message);
          page=result.data||[];for(const t of page)if(t.record_id)tombstones.add(t.record_id);
          from+=500;progress('deleted',tombstones.size,null);
        }while(page.length===500);
        deletedLeadIds=tombstones;
        const canSee=(key,item)=>{
          if(key==='leads'&&deletedLeadIds.has(item.id))return false;
          if(CHILD_KEYS.includes(key)&&deletedLeadIds.has(leadIdOf(item)))return false;
          if(isAdmin())return true;
          const owner=item.owner_id||item.ownerId||profileByName.get(String(item.assigned||'').trim().toLowerCase())||(
            CHILD_KEYS.includes(key)?(db.leads||[]).find(l=>l.id===leadIdOf(item))?.owner_id:null
          );
          return !!owner&&accessibleOwnerIds.has(owner);
        };
        // Read the incremental window with a small overlap; deduplicate by record ID.
        const since=new Date(Math.max(0,new Date(lastRefreshAt).getTime()-5000)).toISOString();
        const incoming=[];from=0;page=[];
        do{
          const result=await client.from('crm_records').select('id,record_type,payload,owner_id,created_by,updated_at')
            .gte('updated_at',since).order('updated_at',{ascending:true}).order('id',{ascending:true}).range(from,from+499);
          if(result.error)throw new Error('Cloud records refresh नहीं हुए: '+result.error.message);
          page=result.data||[];incoming.push(...page);from+=500;
          progress('records',incoming.length,null);
        }while(page.length===500);
        const indexes=Object.fromEntries(Object.keys(types).map(key=>[key,new Map((db[key]||[]).map((x,i)=>[x.id,i]))]));
        let applied=0,skipped=0;
        for(const row of incoming){
          const key=reverse[row.record_type];if(!key)continue;
          const item={...(row.payload||{}),id:row.id,owner_id:row.owner_id,created_by:row.created_by};
          if(key==='leads'&&deletedLeadIds.has(row.id)){skipped++;continue;}
          if(!canSee(key,item)){skipped++;continue;}
          const idx=indexes[key].get(row.id);
          const current=idx===undefined?null:db[key][idx];
          // Preserve local edits made after the refresh began; they will be picked up next pass.
          if(current&&JSON.stringify(current)!==snapshot.get(key+':'+row.id)){skipped++;continue;}
          if(current)db[key][idx]=item;else{indexes[key].set(row.id,(db[key]||[]).length);(db[key]||(db[key]=[])).push(item);}
          applied++;
        }
        // Tombstones always win over cached or incremental rows, including children in every screen.
        db.leads=(db.leads||[]).filter(x=>!deletedLeadIds.has(x.id));
        const liveLeadIds=new Set(db.leads.map(x=>x.id));
        for(const key of CHILD_KEYS)db[key]=(db[key]||[]).filter(x=>liveLeadIds.has(leadIdOf(x)));
        if(!isAdmin()){
          for(const key of Object.keys(types))db[key]=(db[key]||[]).filter(x=>canSee(key,x));
        }
        safeCacheSave(db);
        window.srRender?.();
        lastRefreshAt=refreshStartedAt;
        try{localStorage.setItem(REFRESH_STATE_KEY,lastRefreshAt)}catch(_){}
        const result={applied,skipped,loaded:incoming.length,deleted:deletedLeadIds.size,refreshedAt:refreshStartedAt};
        window.dispatchEvent(new CustomEvent('sr-cloud-refresh-complete',{detail:result}));
        return result;
      }catch(err){
        window.dispatchEvent(new CustomEvent('sr-cloud-refresh-error',{detail:err?.message||String(err)}));
        throw err;
      }
    })();
    try{return await refreshInFlight}finally{refreshInFlight=null;}
  }

  window.srCloudInit=init;window.srCloudRefresh=refreshFromCloud;
  window.addEventListener('online',async()=>{if(!ready||!window.srDb)return;try{await flushDeletes()}catch(err){console.warn('Pending CRM deletes still waiting:',err.message)}try{await persist(window.srDb)}catch(err){console.warn('CRM cloud sync retry failed:',err.message)}});
})();