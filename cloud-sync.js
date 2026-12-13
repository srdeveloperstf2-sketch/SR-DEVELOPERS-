(() => {
  const types={leads:'lead',followups:'followup',visits:'visit',bookings:'booking',attendance:'attendance',callLogs:'call_log',inventory:'inventory',payments:'payment',partners:'partner',partnerPayouts:'partner_payout',messages:'message',resources:'resource'};
  const reverse=Object.fromEntries(Object.entries(types).map(([k,v])=>[v,k]));
  let client=null,user=null,profile=null,ready=false,queue=Promise.resolve(),profileByName=new Map(),accessibleOwnerIds=new Set(),tombstoneChannel=null,deletedLeadIds=new Set(),lastRefreshAt=new Date(0).toISOString(),refreshInFlight=null,tombstoneEventSequence=0;
  const tombstoneEventChanges=new Map();
  const refreshCheckpointKey=()=>`srcrm_refresh_checkpoint_v1:${user?.id||'unknown'}`;
  const uuid=()=>crypto.randomUUID();
  function safeCacheSave(db){try{localStorage.setItem('srcrm_v11',JSON.stringify(db));return true;}catch(err){console.warn('CRM local cache save failed; cloud remains primary:',err);window.dispatchEvent(new CustomEvent('sr-local-storage-full'));return false;}}
  const normalize=(item)=>({...item,id:item.id||uuid()});
  function ownerFor(key,item,db){
    const byName=name=>profileByName.get(String(name||'').trim().toLowerCase());
    if(key==='leads') return item.owner_id||item.ownerId||byName(item.assigned)||user.id;
    if(['followups','visits','bookings','callLogs'].includes(key)){
      const lead=(db.leads||[]).find(x=>x.id===(item.lead||item.lead_id));
      // Fail closed if a parent lead is not hydrated: do not silently reassign
      // child activity to the current user during background migration.
      return item.owner_id||item.ownerId||(lead?(lead.owner_id||lead.ownerId||byName(lead.assigned)):null)||null;
    }
    return item.owner_id||item.ownerId||user.id;
  }
  const isAdmin=()=>String(profile?.role||'').trim().toLowerCase()==='admin';
  function setStaffDirectory(profiles){
    const activeProfiles=Array.isArray(profiles)?profiles:[];
    profileByName=new Map(activeProfiles.map(p=>[String(p.full_name||'').trim().toLowerCase(),p.id]));
    window.srEmployeeDirectory=activeProfiles;
    const currentRole=String(profile?.role||'').trim().toLowerCase().replace(/[\s-]+/g,'_');
    const allowed=new Set([user.id]);
    if(currentRole==='admin') activeProfiles.forEach(p=>allowed.add(p.id));
    else {
      const visible=[...activeProfiles,{...profile,id:user.id}];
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
  }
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
        const parentLeadId=item.lead||item.lead_id;
        const isLeadChild=['followups','visits','bookings','callLogs'].includes(key);
        if(isLeadChild&&!parentLeadId)continue;
        if(isLeadChild&&deletedLeadIds.has(String(parentLeadId)))continue;
        if(['followups','visits','bookings'].includes(key)&&deletedLeadIds.has(item.lead))continue;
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
    const initializationStartedAt=new Date().toISOString();
    try{
      const checkpoint=localStorage.getItem(refreshCheckpointKey());
      lastRefreshAt=checkpoint&&Number.isFinite(Date.parse(checkpoint))?checkpoint:initializationStartedAt;
    }catch(_){lastRefreshAt=initializationStartedAt;}
    tombstoneEventChanges.clear();
    tombstoneEventSequence=0;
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
    // Client writes and visibility checks follow the active reporting tree.
    // Supabase RLS remains the authoritative access-control boundary.
    setStaffDirectory(profiles||[]);
    // Load the first page immediately; fetch additional pages only when needed.
    // This avoids a slow unbounded response while preserving every visible CRM record.
    // Keep the login-critical request deliberately small. The remaining records
    // are hydrated after the app is usable, so large CRM histories cannot block login.
    deletedLeadIds=new Set();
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
      if(key==='leads'&&deletedLeadIds.has(item.id))return false;
      if(['followups','visits','bookings','callLogs'].includes(key)&&deletedLeadIds.has(item.lead||item.lead_id))return false;
      if(isAdmin())return true;
      if(item.created_by===user.id||item.createdById===user.id)return true;
      const byNameLocal=name=>profileByName.get(String(name||'').trim().toLowerCase());
      let owner=item.owner_id||item.ownerId||byNameLocal(item.assigned);
      if(!owner&&['followups','visits','bookings','callLogs'].includes(key)){
        const lead=(db.leads||[]).find(x=>x.id===(item.lead||item.lead_id));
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
    if(deletedLeadIds.size)db.leads=(db.leads||[]).filter(item=>!deletedLeadIds.has(item.id));
    safeCacheSave(db);
    window.srCloudPersist=persist;window.srCloudDelete=deleteRecord;window.srCloudListArchivedLeads=listArchivedLeads;window.srCloudRestoreArchivedLead=restoreArchivedLead;ready=true;window.srCloudReady=true;
    try{
      if(tombstoneChannel)client.removeChannel(tombstoneChannel);
      tombstoneChannel=client.channel('srcrm-lead-tombstones-'+user.id)
        .on('postgres_changes',{event:'*',schema:'public',table:'crm_record_tombstones',filter:'record_type=eq.lead'},event=>{
          const recordId=event?.new?.record_id||event?.old?.record_id;
          if(!recordId)return;
          if(event?.eventType==='DELETE'){
            tombstoneEventSequence++;
            tombstoneEventChanges.set(recordId,{sequence:tombstoneEventSequence,exists:false});
            deletedLeadIds.delete(recordId);
            if(ready)setTimeout(()=>refreshFromCloud().catch(err=>console.warn('Restored lead refresh failed:',err)),0);
            return;
          }
          const exists=true;
          tombstoneEventSequence++;
          tombstoneEventChanges.set(recordId,{sequence:tombstoneEventSequence,exists});
          deletedLeadIds.add(recordId);
          db.leads=(db.leads||[]).filter(item=>item.id!==recordId);
          for(const key of ['followups','visits','bookings','callLogs']){
            const hidden=(db[key]||[]).filter(item=>String(item.lead||item.lead_id||'')===String(recordId));
            if(hidden.length){
              db._restrictedCache=db._restrictedCache||[];
              for(const item of hidden)db._restrictedCache.push({key,item});
              db[key]=(db[key]||[]).filter(item=>String(item.lead||item.lead_id||'')!==String(recordId));
            }
          }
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
    async function backgroundUpload(){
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
        const parentLeadId=item.lead||item.lead_id;
        const isLeadChild=['followups','visits','bookings','callLogs'].includes(key);
        if(isLeadChild&&(!parentLeadId||deletedLeadIds.has(String(parentLeadId)))){skippedLocal++;continue;}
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
    window.dispatchEvent(new CustomEvent('sr-cloud-ready',{detail:{count:loadedCount,uploaded:0,skippedLocal:0,role:profile.role,userId:user.id,syncedAt:new Date().toISOString()}}));
    return {loaded:loadedCount,uploaded:0,skippedLocal:0,backgroundLoading:hasMorePages};
  }
  async function refreshFromCloud(){
    if(!ready||!client||!user)throw new Error('पहले CRM में Login करें।');
    if(refreshInFlight)return refreshInFlight;
    refreshInFlight=(async()=>{
      const db=window.srDb;
      if(!db||typeof db!=='object')throw new Error('CRM data अभी तैयार नहीं है।');
      const activeUserId=user.id;
      const since=lastRefreshAt;
      const refreshStartedAt=new Date().toISOString();
      const eventSequenceAtStart=tombstoneEventSequence;
      const pageSize=250;
      const snapshots=Object.fromEntries(Object.keys(types).map(key=>[
        key,new Map((db[key]||[]).filter(item=>item?.id).map(item=>[item.id,JSON.stringify(item)]))
      ]));
      const localIndexes=Object.fromEntries(Object.keys(types).map(key=>[
        key,new Map((db[key]||[]).filter(item=>item?.id).map(item=>[item.id,item]))
      ]));
      for(const cached of (db._restrictedCache||[]))if(types[cached?.key]&&cached.item?.id&&!snapshots[cached.key].has(cached.item.id)){
        snapshots[cached.key].set(cached.item.id,JSON.stringify(cached.item));
        localIndexes[cached.key].set(cached.item.id,cached.item);
      }
      const changedDuringRefresh=(key,id)=>{
        const had=snapshots[key]?.has(id)||false;
        const current=(db[key]||[]).find(item=>item.id===id)||null;
        if(!had)return !!current;
        if(!current)return true;
        return snapshots[key].get(id)!==JSON.stringify(current);
      };
      const [profilesResult]=await Promise.all([
        client.from('profiles').select('id,employee_code,full_name,role,designation,manager_id,team_leader_id,is_active').eq('is_active',true)
      ]);
      if(profilesResult.error)throw new Error('Staff access refresh failed: '+profilesResult.error.message);
      const profiles=profilesResult.data||[];
      const currentProfile=profiles.find(item=>item.id===activeUserId);
      if(!currentProfile)throw new Error('Staff access refresh failed: active profile was not found.');

      const changedRows=[];
      for(let from=0;;from+=pageSize){
        const {data:page,error}=await client.from('crm_records')
          .select('id,record_type,payload,owner_id,created_by,updated_at')
          .gte('updated_at',since).order('updated_at',{ascending:true}).order('id',{ascending:true})
          .range(from,from+pageSize-1);
        if(error)throw new Error('Lead refresh failed: '+error.message);
        changedRows.push(...(page||[]));
        if((page||[]).length<pageSize)break;
      }

      const refreshedTombstones=new Set();
      for(let from=0;;from+=500){
        const {data:page,error}=await client.from('crm_record_tombstones').select('record_id,record_type')
          .eq('record_type','lead').order('record_id',{ascending:true}).range(from,from+499);
        if(error)throw new Error('Deleted lead state refresh failed: '+error.message);
        for(const item of (page||[]))if(item.record_id)refreshedTombstones.add(item.record_id);
        if((page||[]).length<500)break;
      }
      for(const [recordId,change] of tombstoneEventChanges){
        if(change.sequence<=eventSequenceAtStart)continue;
        if(change.exists)refreshedTombstones.add(recordId);
        else refreshedTombstones.delete(recordId);
      }
      if(!ready||user?.id!==activeUserId)throw new Error('Login session changed during refresh.');

      profile={...profile,...currentProfile};
      window.srCurrentProfile={...(window.srCurrentProfile||{}),...profile};
      setStaffDirectory(profiles);
      window.srSetProfiles?.(profiles);
      window.dispatchEvent(new CustomEvent('sr-profile-refreshed',{detail:{profile}}));
      deletedLeadIds=refreshedTombstones;
      const byName=name=>profileByName.get(String(name||'').trim().toLowerCase());
      const isSuppressed=(key,item)=>(key==='leads'&&deletedLeadIds.has(item.id))||
        (['followups','visits','bookings','callLogs'].includes(key)&&deletedLeadIds.has(item.lead||item.lead_id));
      const canSee=(key,item)=>{
        if(isSuppressed(key,item))return false;
        if(isAdmin())return true;
        if(item.created_by===user.id||item.createdById===user.id)return true;
        let owner=item.owner_id||item.ownerId||byName(item.assigned);
        if(!owner&&['followups','visits','bookings','callLogs'].includes(key)){
          const lead=(db.leads||[]).find(record=>record.id===(item.lead||item.lead_id));
          owner=lead?.owner_id||lead?.ownerId||byName(lead?.assigned)||lead?.created_by;
        }
        return !!owner&&accessibleOwnerIds.has(owner);
      };
      let removed=0,updated=0,deferredUpdatedAt=null;
      const restricted=Array.isArray(db._restrictedCache)?db._restrictedCache:[];
      const remainingRestricted=[];
      for(const cached of restricted){
        if(!types[cached.key]||!cached.item||isSuppressed(cached.key,cached.item))continue;
        if(canSee(cached.key,cached.item)){
          const list=db[cached.key]||(db[cached.key]=[]);
          if(!list.some(item=>item.id===cached.item.id))list.push(cached.item);
        }else remainingRestricted.push(cached);
      }
      const nextRestricted=[...remainingRestricted];
      for(const key of Object.keys(types)){
        const visible=[];
        for(const item of (db[key]||[])){
          if(isSuppressed(key,item)){
            if(key==='leads')removed++;
            else nextRestricted.push({key,item});
            continue;
          }
          if(canSee(key,item))visible.push(item);
          else nextRestricted.push({key,item});
        }
        db[key]=visible;
      }
      const restrictedIds=new Set();
      db._restrictedCache=nextRestricted.filter(item=>{
        const key=item?.key+'\u0000'+item?.item?.id;
        if(restrictedIds.has(key))return false;
        restrictedIds.add(key);return true;
      });
      for(const row of changedRows){
        const key=reverse[row.record_type];if(!key)continue;
        const payload={...(row.payload||{}),id:row.id,owner_id:row.owner_id,created_by:row.created_by};
        if(key==='leads'&&deletedLeadIds.has(row.id))continue;
        if(isSuppressed(key,payload)){
          if(key==='leads')removed++;
          continue;
        }
        if(!canSee(key,payload)){
          const stash=db._restrictedCache||(db._restrictedCache=[]);
          if(!stash.some(item=>item.key===key&&item.item?.id===row.id))stash.push({key,item:payload});
          continue;
        }
        const current=localIndexes[key]?.get(row.id);
        if(changedDuringRefresh(key,row.id)){
          const changedAt=Date.parse(row.updated_at||'');
          if(Number.isFinite(changedAt)&&changedAt<Date.parse(refreshStartedAt)&&
             (!deferredUpdatedAt||changedAt<deferredUpdatedAt))deferredUpdatedAt=changedAt;
          continue;
        }
        if(current){
          const list=db[key]||(db[key]=[]);
          const index=list.findIndex(item=>item.id===row.id);
          if(index>=0)list[index]=payload;
          else{list.push(payload);updated++;}
        }else{
          const list=db[key]||(db[key]=[]);
          list.push(payload);updated++;
        }
      }
      // Start-time checkpointing leaves any server edits made during this pass
      // eligible for the next pass. Local edits skipped above also hold back
      // the checkpoint when their cloud version predates this pass.
      lastRefreshAt=refreshStartedAt;
      if(deferredUpdatedAt&&deferredUpdatedAt<Date.parse(lastRefreshAt))
        lastRefreshAt=new Date(deferredUpdatedAt-1).toISOString();
      if(!safeCacheSave(db)){lastRefreshAt=since;throw new Error('CRM local cache save failed; refresh checkpoint was not advanced.');}
      try{localStorage.setItem(refreshCheckpointKey(),lastRefreshAt);}
      catch(err){lastRefreshAt=since;console.warn('CRM refresh checkpoint could not be saved; the next refresh will retry:',err);}
      for(const [recordId,change] of tombstoneEventChanges)
        if(change.sequence<=tombstoneEventSequence)tombstoneEventChanges.delete(recordId);
      window.srRender?.();
      window.dispatchEvent(new CustomEvent('sr-cloud-refresh-complete',{detail:{updated,removed,syncedAt:new Date().toISOString()}}));
      return {updated,removed};
    })();
    try{return await refreshInFlight;}finally{refreshInFlight=null;}
  }
  window.srCloudRefresh=refreshFromCloud;
  window.srCloudInit=init;
  window.addEventListener('online',async()=>{if(!ready||!window.srDb)return;try{await flushDeletes()}catch(err){console.warn('Pending CRM deletes still waiting:',err.message)}try{await persist(window.srDb)}catch(err){console.warn('CRM cloud sync retry failed:',err.message)}});
})();
