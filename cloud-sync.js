(() => {
  const types={leads:'lead',followups:'followup',visits:'visit',bookings:'booking',attendance:'attendance',callLogs:'call_log',inventory:'inventory',payments:'payment',partners:'partner',partnerPayouts:'partner_payout',messages:'message',resources:'resource'};
  const reverse=Object.fromEntries(Object.entries(types).map(([k,v])=>[v,k]));
  let client=null,user=null,profile=null,ready=false,queue=Promise.resolve(),profileByName=new Map(),accessibleOwnerIds=new Set(),tombstoneChannel=null,deletedLeadIds=new Set(),lastRefreshAt=null,refreshCheckpointKey=null,tombstoneCheckpointKey=null;
  const uuid=()=>crypto.randomUUID();
  function safeCacheSave(db){try{localStorage.setItem('srcrm_v11',JSON.stringify(db));return true;}catch(err){console.warn('CRM local cache save failed; cloud remains primary:',err);window.dispatchEvent(new CustomEvent('sr-local-storage-full'));return false;}}
  function suppressLeadChildren(db,leadId){
    const id=String(leadId||'');if(!id)return;
    const followupIds=(db.followups||[]).filter(item=>String(item.lead||item.lead_id||'')===id).map(item=>item.id).filter(Boolean);
    const visitIds=(db.visits||[]).filter(item=>String(item.lead||item.lead_id||'')===id).map(item=>item.id).filter(Boolean);
    for(const key of ['followups','visits','bookings','callLogs'])db[key]=(db[key]||[]).filter(item=>String(item.lead||item.lead_id||'')!==id);
    window.dispatchEvent(new CustomEvent('sr-cancel-lead-reminders',{detail:{leadId:id,followupIds,visitIds}}));
  }
  const normalize=(item)=>({...item,id:item.id||uuid()});
  function ownerFor(key,item,db){
    const byName=name=>profileByName.get(String(name||'').trim().toLowerCase());
    if(key==='leads') return item.owner_id||item.ownerId||byName(item.assigned)||user.id;
    if(['followups','visits','bookings','callLogs'].includes(key)){
      const leadId=item.lead||item.lead_id;
      const lead=(db.leads||[]).find(x=>x.id===leadId);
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
        const parentLeadId=item.lead||item.lead_id;
        const isLeadChild=['followups','visits','bookings','callLogs'].includes(key);
        // A child without a resolvable parent must never be uploaded: otherwise
        // its deletion state cannot be checked against the authoritative tombstones.
        if(isLeadChild&&!parentLeadId)continue;
        if(isLeadChild&&deletedLeadIds.has(String(parentLeadId)))continue;
        const ownerId=ownerFor(key,item,db);
        // Never try to upload another employee's locally cached records.
        // Supabase RLS allows only the signed-in user, Admin, or visible team owners.
        if(!canWriteOwner(ownerId))continue;
        if(item.created_by&&item.created_by!==user.id&&!isAdmin())continue;
        rows.push({id:item.id,record_type:type,payload:item,owner_id:ownerId,created_by:isAdmin()?(item.created_by||user.id):user.id,updated_at:new Date().toISOString()});
      }
    }
    if(!rows.length)return;
    // Postgres rejects one ON CONFLICT statement when the same target ID
    // appears more than once (SQLSTATE 21000). Keep the last local snapshot
    // for duplicate IDs of the same record type, but fail closed on an ID
    // collision across different CRM record types.
    const uniqueRows=new Map();
    for(const row of rows){
      const previous=uniqueRows.get(row.id);
      if(previous&&previous.record_type!==row.record_type){
        const message='CRM sync blocked: duplicate record ID is used by multiple record types ('+row.id+').';
        window.dispatchEvent(new CustomEvent('sr-cloud-error',{detail:message}));
        throw new Error(message);
      }
      uniqueRows.set(row.id,row);
    }
    const uploadRows=[...uniqueRows.values()];
    // Keep the queue usable after a failed write, but never report a failed
    // cloud write as a successful sync to the caller.
    const task=queue.catch(()=>{}).then(async()=>{
      const {error}=await client.from('crm_records').upsert(uploadRows,{onConflict:'id'});
      if(error)throw error;
      return {synced:uploadRows.length};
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
  async function deleteNonLeadRecord(item,type){
    return await client.from('crm_records').delete().eq('id',item.id).eq('record_type',type);
  }
  async function flushDeletes(){
    if(!ready||!client||!user)return;
    const pending=readDeleteQueue();
    if(!pending.length)return;
    const remaining=[];
    for(const item of pending){
      const type=types[item.key];
      if(!type||!item.id){remaining.push(item);const message='Invalid pending CRM delete entry retained for repair.';console.error(message,item);window.dispatchEvent(new CustomEvent('sr-cloud-error',{detail:message}));continue;}
      const archiveKeys=['leads','followups','visits','bookings','callLogs'];
      // Keep lead-linked activity in the protected archive as well; hard-deleting
      // child rows loses call/follow-up history and can leave broken references.
      const shouldArchive=archiveKeys.includes(item.key);
      const result=shouldArchive
        ? await client.rpc('archive_crm_record',{p_record_id:item.id,p_record_type:type})
        : await deleteNonLeadRecord(item,type);
      if(result.error){remaining.push(item);console.error('CRM cloud delete/archive:',result.error.message);window.dispatchEvent(new CustomEvent('sr-cloud-error',{detail:'Cloud delete/archive failed: '+result.error.message}));continue;}
      if(shouldArchive&&!result.data){
        const [{data:tombstone,error:tombstoneError},{data:archived,error:archiveError}]=await Promise.all([
          client.from('crm_record_tombstones').select('record_id').eq('record_id',item.id).eq('record_type',type).maybeSingle(),
          client.from('crm_deleted_records').select('archive_id').eq('record_id',item.id).eq('record_type',type).limit(1)
        ]);
        if(tombstoneError||archiveError||!tombstone||!archived?.length){
          remaining.push(item);
          const message='Cloud archive was not confirmed for record '+item.id+' ('+type+'); delete remains queued.';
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
  async function init(supabase,userData,profileData){
    client=supabase;user=userData;profile=profileData;ready=false;refreshCheckpointKey='srcrm_refresh_checkpoint_v1:'+user.id;tombstoneCheckpointKey='srcrm_tombstone_checkpoint_v1:'+user.id;
    try{lastRefreshAt=localStorage.getItem(refreshCheckpointKey)||new Date(Date.now()-60000).toISOString();}catch(_){lastRefreshAt=new Date(Date.now()-60000).toISOString();}
    window.srCloudReady=false;
    // A first-ever login performs one complete tombstone bootstrap. Later logins
    // read only the small overlap since the last cache-confirmed tombstone checkpoint.
    const tombstoneScanStartedAt=new Date().toISOString();
    let tombstoneSince=null;
    try{const saved=localStorage.getItem(tombstoneCheckpointKey);if(saved&&Number.isFinite(Date.parse(saved)))tombstoneSince=new Date(Date.parse(saved)-60000).toISOString();}catch(_){}
    // Start independent login-critical reads together to avoid serial network round trips.
    const tombstoneQuery=client.from('crm_record_tombstones').select('record_id,record_type,deleted_at').eq('record_type','lead');
    if(tombstoneSince)tombstoneQuery.gte('deleted_at',tombstoneSince);
    const [profilesResult,deletedFirst,first]=await Promise.all([
      client.from('profiles').select('id,employee_code,full_name,role,designation,manager_id,team_leader_id,is_active').eq('is_active',true),
      tombstoneQuery.order('deleted_at',{ascending:true}).order('record_id',{ascending:true}).range(0,499),
      client.from('crm_records').select('id,record_type,payload,owner_id,created_by,updated_at').order('id',{ascending:true}).range(0,49)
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
    let deletedPage=deletedFirst.data||[];
    for(const item of deletedPage)if(item.record_id)deletedLeadIds.add(item.record_id);
    for(let from=500;deletedPage.length===500;from+=500){
      const next=await client.from('crm_record_tombstones').select('record_id,record_type,deleted_at')
        .eq('record_type','lead').gte('deleted_at',tombstoneSince||'1970-01-01T00:00:00.000Z').order('deleted_at',{ascending:true}).order('record_id',{ascending:true}).range(from,from+499);
      if(next.error)throw new Error('Cloud deleted-lead state load failed: '+next.error.message);
      deletedPage=next.data||[];
      for(const item of deletedPage)if(item.record_id)deletedLeadIds.add(item.record_id);
    }
    const pageSize=50;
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
      if(!owner&&['followups','visits','bookings','callLogs'].includes(key)){
        const leadId=item.lead||item.lead_id;
        const lead=(db.leads||[]).find(x=>x.id===leadId);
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
    if(deletedLeadIds.size){db.leads=(db.leads||[]).filter(item=>!deletedLeadIds.has(item.id));for(const id of deletedLeadIds)suppressLeadChildren(db,id);}
    // Visibility filtering and tombstone suppression can shrink/reorder arrays.
    // Rebuild ID indexes only after those mutations so background pagination never
    // writes a cloud row into a stale array position or duplicates a cached record.
    for(const key of Object.keys(types)){
      dbIndex[key]=new Map((db[key]||[]).map((item,index)=>[item.id,index]));
    }
    const initCacheSaved=safeCacheSave(db);
    if(initCacheSaved){try{localStorage.setItem(tombstoneCheckpointKey,tombstoneScanStartedAt);}catch(err){console.warn('Tombstone checkpoint save failed; next login will repeat the safe overlap:',err)}}
    window.srCloudPersist=persist;window.srCloudDelete=deleteRecord;window.srCloudListArchivedLeads=listArchivedLeads;ready=true;window.srCloudReady=true;
    try{
      if(tombstoneChannel)client.removeChannel(tombstoneChannel);
      tombstoneChannel=client.channel('srcrm-lead-tombstones-'+user.id)
        .on('postgres_changes',{event:'*',schema:'public',table:'crm_record_tombstones',filter:'record_type=eq.lead'},event=>{
          if(event?.eventType==='DELETE')return;
          const recordId=event?.new?.record_id||event?.old?.record_id;
          if(!recordId)return;
          // Keep the in-memory authority in sync with the realtime event too.
          // Otherwise a later persist/background upload could reintroduce a stale lead.
          deletedLeadIds.add(recordId);
          db.leads=(db.leads||[]).filter(item=>item.id!==recordId);
          suppressLeadChildren(db,recordId);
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
      // The first login page contains only 50 rows. Do not treat every locally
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
        const parentLeadId=item.lead||item.lead_id;
        const isLeadChild=['followups','visits','bookings','callLogs'].includes(key);
        // Fail closed for orphan child activity; a valid parent need not be in the first local page.
        // Known-deleted parents are rejected using the authoritative tombstone set.
        if(isLeadChild&&(!parentLeadId||deletedLeadIds.has(String(parentLeadId)))){skippedLocal++;continue;}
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
              // A tombstone must suppress stale leads and all child activity on every
              // hydration path, including pages loaded after the login screen opens.
              if(key==='leads'&&deletedLeadIds.has(row.id))continue;
              const parentLeadId=payload.lead||payload.lead_id;
              if(['followups','visits','bookings','callLogs'].includes(key)&&(!parentLeadId||deletedLeadIds.has(String(parentLeadId))))continue;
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
  let refreshInFlight=null;
  async function refreshFromCloud(){
    if(!ready||!client||!user)throw new Error('पहले CRM में Login करें।');
    if(refreshInFlight)return refreshInFlight;
    refreshInFlight=(async()=>{
      const db=window.srDb;
      if(!db)throw new Error('CRM data अभी तैयार नहीं है।');
      // Refresh the reporting tree before applying changed rows. A manager/team
      // assignment can change while the app stays open; stale access lists must
      // not keep former team members' records visible on this device.
      const {data:latestProfiles,error:latestProfilesError}=await client.from('profiles')
        .select('id,employee_code,full_name,role,designation,manager_id,team_leader_id,is_active')
        .eq('is_active',true);
      if(latestProfilesError)throw new Error('Staff access refresh failed: '+latestProfilesError.message);
      const latestSelf=(latestProfiles||[]).find(p=>p.id===user.id);
      if(!latestSelf)throw new Error('आपका कर्मचारी प्रोफ़ाइल सक्रिय नहीं है। कृपया Admin से संपर्क करें।');
      // Apply role and reporting changes for the signed-in employee too; using
      // the login-time profile here could preserve elevated client-side visibility.
      profile={...profile,...latestSelf};
      profileByName=new Map((latestProfiles||[]).map(p=>[String(p.full_name||'').trim().toLowerCase(),p.id]));
      window.srEmployeeDirectory=latestProfiles||[];
      const currentRole=String(profile?.role||'').trim().toLowerCase().replace(/[\s-]+/g,'_');
      const refreshedAllowed=new Set([user.id]);
      if(currentRole==='admin') (latestProfiles||[]).forEach(p=>refreshedAllowed.add(p.id));
      else {
        const visible=[...(latestProfiles||[]),{...profile,id:user.id}];
        let changed=true;
        while(changed){
          changed=false;
          for(const p of visible){
            if(refreshedAllowed.has(p.id))continue;
            const isTeamLeaderMember=currentRole==='team_leader'&&p.team_leader_id===user.id;
            const reportsToVisible=currentRole==='manager'&&(refreshedAllowed.has(p.manager_id)||refreshedAllowed.has(p.team_leader_id));
            if(isTeamLeaderMember||reportsToVisible){refreshedAllowed.add(p.id);changed=true;}
          }
        }
      }
      accessibleOwnerIds=refreshedAllowed;
      const pageSize=100;let from=0,updated=0,removed=0;
      const since=new Date(new Date(lastRefreshAt||0).getTime()-60000).toISOString();
      const refreshStartedAt=new Date().toISOString();
      const byName=name=>profileByName.get(String(name||'').trim().toLowerCase());
      const indexes=Object.fromEntries(Object.keys(types).map(key=>[key,new Map((db[key]||[]).map((item,index)=>[item.id,index]))]));
      const newlyRestricted=[];
      const canSee=(key,item)=>{
        if(isAdmin())return true;
        if(item.created_by===user.id||item.createdById===user.id)return true;
        let owner=item.owner_id||item.ownerId||byName(item.assigned);
        if(!owner&&['followups','visits','bookings','callLogs'].includes(key)){
          const leadId=item.lead||item.lead_id;
          const lead=(db.leads||[]).find(x=>x.id===leadId);
          owner=lead?.owner_id||lead?.ownerId||byName(lead?.assigned)||lead?.created_by;
        }
        return !!owner&&accessibleOwnerIds.has(owner);
      };
      // Pull only rows changed since the previous successful refresh. This
      // includes newly assigned leads without logging out or downloading all history.
      while(true){
        const {data:page,error}=await client.from('crm_records')
          .select('id,record_type,payload,owner_id,created_by,updated_at')
          .gte('updated_at',since).order('updated_at',{ascending:true}).order('id',{ascending:true})
          .range(from,from+pageSize-1);
        if(error)throw new Error('Lead refresh failed: '+error.message);
        for(const row of(page||[])){
          const key=reverse[row.record_type];if(!key)continue;
          const payload={...(row.payload||{}),id:row.id,owner_id:row.owner_id,created_by:row.created_by};
          const existingIndex=indexes[key].get(row.id);
          if(!canSee(key,payload)){
            // If ownership/reporting access was revoked, do not leave an old
            // locally cached copy visible in the active staff workspace.
            if(existingIndex!==undefined)newlyRestricted.push({key,item:db[key][existingIndex]});
            continue;
          }
          const restrictedCache=db._restrictedCache||(db._restrictedCache=[]);
          for(let i=restrictedCache.length-1;i>=0;i--){
            if(restrictedCache[i]?.key===key&&restrictedCache[i]?.item?.id===row.id)restrictedCache.splice(i,1);
          }
          if(key==='leads'&&deletedLeadIds.has(row.id))continue;
          const parentLeadId=payload.lead||payload.lead_id;
          if(['followups','visits','bookings','callLogs'].includes(key)&&(!parentLeadId||deletedLeadIds.has(String(parentLeadId))))continue;
          db[key]=db[key]||[];
          const idx=indexes[key].get(row.id);
          if(idx!==undefined){db[key][idx]=payload;updated++;}
          else{indexes[key].set(row.id,db[key].length);db[key].push(payload);updated++;}
        }
        if((page||[]).length<pageSize)break;
        from+=pageSize;
      }
      if(newlyRestricted.length){
        const restrictedCache=db._restrictedCache||(db._restrictedCache=[]);
        const restrictedIds=new Set(newlyRestricted.map(x=>x.key+'|'+x.item.id));
        for(const entry of newlyRestricted){
          if(!restrictedCache.some(x=>x.key===entry.key&&x.item?.id===entry.item.id))restrictedCache.push(entry);
        }
        for(const key of Object.keys(types)){
          db[key]=(db[key]||[]).filter(item=>!restrictedIds.has(key+'|'+item.id));
        }
      }
      // Read only tombstones newer than the last cache-confirmed checkpoint.
      // The 60-second overlap handles timestamp ties/retries without rescanning history.
      let tombFrom=0;
      let tombstonePage;
      const tombstoneSince=(()=>{try{const saved=localStorage.getItem(tombstoneCheckpointKey);return saved&&Number.isFinite(Date.parse(saved))?new Date(Date.parse(saved)-60000).toISOString():'1970-01-01T00:00:00.000Z';}catch(_){return '1970-01-01T00:00:00.000Z';}})();
      while(true){
        const {data:page,error}=await client.from('crm_record_tombstones').select('record_id,record_type,deleted_at')
          .eq('record_type','lead').gte('deleted_at',tombstoneSince).order('deleted_at',{ascending:true}).order('record_id',{ascending:true}).range(tombFrom,tombFrom+499);
        if(error)throw new Error('Deleted lead state refresh failed: '+error.message);
        tombstonePage=page||[];
        for(const item of tombstonePage){
          if(item.record_id&&!deletedLeadIds.has(item.record_id)){
            deletedLeadIds.add(item.record_id);
            const before=(db.leads||[]).length;
            db.leads=(db.leads||[]).filter(x=>x.id!==item.record_id);
            suppressLeadChildren(db,item.record_id);
            if(db.leads.length!==before)removed++;
          }
        }
        if(tombstonePage.length<500)break;
        tombFrom+=500;
      }
      // Advance both watermarks only after every page and the local cache save succeeds.
      // Updates arriving after refreshStartedAt remain eligible for the next refresh.
      if(!safeCacheSave(db))throw new Error('Local CRM cache save नहीं हुआ; refresh checkpoint आगे नहीं बढ़ाया गया।');
      // Persist the per-user checkpoint only after the updated CRM cache is saved.
      // The 60-second overlap makes retries idempotent when the checkpoint write fails.
      try{localStorage.setItem(refreshCheckpointKey,refreshStartedAt);localStorage.setItem(tombstoneCheckpointKey,refreshStartedAt);}catch(err){throw new Error('Refresh checkpoint save failed; retry सुरक्षित है: '+(err?.message||String(err)));}
      lastRefreshAt=refreshStartedAt;
      window.srRender?.();
      window.dispatchEvent(new CustomEvent('sr-cloud-refresh-complete',{detail:{updated,removed}}));
      return {updated,removed};
    })();
    try{return await refreshInFlight;}finally{refreshInFlight=null;}
  }
  window.srCloudRefresh=refreshFromCloud;
  window.srCloudInit=init;
  window.addEventListener('online',async()=>{if(!ready||!window.srDb)return;try{await flushDeletes()}catch(err){console.warn('Pending CRM deletes still waiting:',err.message)}try{await persist(window.srDb)}catch(err){console.warn('CRM cloud sync retry failed:',err.message)}});
})();