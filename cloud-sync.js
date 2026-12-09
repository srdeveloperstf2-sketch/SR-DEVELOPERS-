(() => {
  const types={leads:'lead',followups:'followup',visits:'visit',bookings:'booking',attendance:'attendance',callLogs:'call_log',inventory:'inventory',payments:'payment',partners:'partner',partnerPayouts:'partner_payout',messages:'message',resources:'resource'};
  const reverse=Object.fromEntries(Object.entries(types).map(([k,v])=>[v,k]));
  let client=null,user=null,profile=null,ready=false,queue=Promise.resolve(),profileByName=new Map(),accessibleOwnerIds=new Set();
  const uuid=()=>crypto.randomUUID();
  function safeCacheSave(db){try{localStorage.setItem('srcrm_v11',JSON.stringify(db));return true;}catch(err){console.warn('CRM local cache save failed; cloud remains primary:',err);window.dispatchEvent(new CustomEvent('sr-local-storage-full'));return false;}}
  const normalize=(item)=>({...item,id:item.id||uuid()});
  function ownerFor(key,item,db){
    const byName=name=>profileByName.get(String(name||'').trim().toLowerCase());
    if(key==='leads') return item.owner_id||item.ownerId||byName(item.assigned)||user.id;
    if(['followups','visits','bookings'].includes(key)){
      const lead=(db.leads||[]).find(x=>x.id===item.lead);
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
    // Legacy queued lead deletes must never be executed as hard deletes.
    const pending=readDeleteQueue().filter(item=>item.key!=='leads');
    writeDeleteQueue(pending);
    if(!pending.length)return;
    const remaining=[];
    for(const item of pending){
      const type=types[item.key];
      if(!type||!item.id)continue;
      const {data:deletedRows,error}=await client.from('crm_records').delete().eq('id',item.id).eq('record_type',type).select('id');
      if(error){remaining.push(item);console.error('CRM cloud delete:',error.message);window.dispatchEvent(new CustomEvent('sr-cloud-error',{detail:'Cloud delete failed: '+error.message}));continue;}
      if(!Array.isArray(deletedRows)||!deletedRows.some(row=>row.id===item.id)){
        remaining.push(item);
        const message='Cloud delete was not confirmed for '+type+' '+item.id+'; check team DELETE permissions/RLS.';
        console.error(message);
        window.dispatchEvent(new CustomEvent('sr-cloud-error',{detail:message}));
      }
    }
    writeDeleteQueue(remaining);
    if(remaining.length)throw new Error('Some deleted records are waiting for cloud sync.');
    window.dispatchEvent(new CustomEvent('sr-cloud-delete-complete',{detail:{deleted:pending.length}}));
  }
  async function archiveLead(id){
    if(!ready||!client||!user)throw new Error('Cloud connection is not ready; lead archive was not saved.');
    const {data:current,error:readError}=await client.from('crm_records').select('id,payload').eq('id',id).eq('record_type','lead').maybeSingle();
    if(readError)throw new Error('Lead archive read failed: '+readError.message);
    if(!current)throw new Error('Lead not found or you do not have permission to archive it.');
    const actorName=profile?.full_name||profile?.employee_code||user.email||'CRM Staff';
    const archivedPayload={...(current.payload||{}),_deleted:true,_deletedAt:new Date().toISOString(),_deletedBy:user.id,_deletedByName:actorName,_deletedByRole:profile?.role||'staff'};
    const {data:updated,error}=await client.from('crm_records').update({payload:archivedPayload,updated_at:new Date().toISOString()}).eq('id',id).eq('record_type','lead').select('id');
    if(error)throw new Error('Lead archive failed: '+error.message);
    if(!Array.isArray(updated)||!updated.some(row=>row.id===id))throw new Error('Lead archive was not confirmed by the server (check UPDATE permissions/RLS).');
    window.dispatchEvent(new CustomEvent('sr-cloud-lead-archived',{detail:{id,payload:archivedPayload}}));
    return {archived:true,payload:archivedPayload};
  }
  async function restoreLead(id){
    if(!isAdmin())throw new Error('Only Admin can restore archived leads.');
    const {data:current,error:readError}=await client.from('crm_records').select('id,payload').eq('id',id).eq('record_type','lead').maybeSingle();
    if(readError)throw new Error('Archived lead read failed: '+readError.message);
    if(!current)throw new Error('Archived lead not found.');
    const payload={...(current.payload||{})};
    ['_deleted','_deletedAt','_deletedBy','_deletedByName','_deletedByRole'].forEach(k=>delete payload[k]);
    const {data:updated,error}=await client.from('crm_records').update({payload,updated_at:new Date().toISOString()}).eq('id',id).eq('record_type','lead').select('id');
    if(error)throw new Error('Lead restore failed: '+error.message);
    if(!Array.isArray(updated)||!updated.some(row=>row.id===id))throw new Error('Lead restore was not confirmed.');
    return {restored:true,payload};
  }
  async function deleteRecord(key,id){
    if(!types[key]||!id)return;
    if(key==='leads')return await archiveLead(id);
    const pending=readDeleteQueue();
    if(!pending.some(x=>x.key===key&&x.id===id)){pending.push({key,id});writeDeleteQueue(pending);}
    if(!ready||!client||!user)return {queued:true};
    const task=queue.catch(()=>{}).then(flushDeletes);
    queue=task;
    return await task;
  }
  async function init(supabase,userData,profileData){
    client=supabase;user=userData;profile=profileData;ready=false;
    window.srCloudReady=false;
    const {data:profiles,error:profilesError}=await client.from('profiles').select('id,employee_code,full_name,role,designation,manager_id,team_leader_id,is_active').eq('is_active',true);
    if(profilesError) throw new Error('Staff directory load failed: '+profilesError.message);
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
    const pageSize=250;
    const first=await client.from('crm_records').select('id,record_type,payload,owner_id,created_by,updated_at').order('id',{ascending:true}).range(0,pageSize-1);
    if(first.error){console.error(first.error);throw new Error('Cloud data load failed: '+first.error.message)}
    const data=[...(first.data||[])];
    const hasMorePages=data.length===pageSize;
    // Fetch only archived lead IDs for every employee so stale device caches are hidden globally.
    // Full archived lead payload remains visible only to Admin through crm_records RLS.
    let archivedLeadIds=new Set();
    if(typeof client.rpc==='function'){
      const archivedResult=await client.rpc('get_archived_crm_lead_ids');
      if(archivedResult.error)throw new Error('Archived lead visibility check failed: '+archivedResult.error.message);
      archivedLeadIds=new Set((archivedResult.data||[]).map(row=>typeof row==='string'?row:row.id).filter(Boolean));
    }
    // Recover safely if the app database was not attached to window before login.
    let db=window.srDb;
    if(!db || typeof db!=='object'){
      try { db=JSON.parse(localStorage.getItem('srcrm_v11')||'{}'); } catch (_) { db={}; }
    }
    if(!db || typeof db!=='object' || Array.isArray(db)) db={};
    for(const key of Object.keys(types)) if(!Array.isArray(db[key])) db[key]=[];
    if(!Array.isArray(db.deletedLeads))db.deletedLeads=[];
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
      if(key==='leads'&&payload._deleted===true){if(isAdmin()&&!db.deletedLeads.some(x=>x.id===row.id))db.deletedLeads.push(payload);seen.add(row.id);continue;}
      const idx=dbIndex[key].get(row.id);
      if(idx!==undefined)db[key][idx]=payload;
      else {dbIndex[key].set(row.id,db[key].length);db[key].push(payload);}
      seen.add(row.id);
    }
    for(const key of Object.keys(types))if(!Array.isArray(db[key]))db[key]=[];
    if(!Array.isArray(db.deletedLeads))db.deletedLeads=[];
    const cachedArchivedIds=archivedLeadIds;
    db.leads=(db.leads||[]).filter(item=>{if(archivedLeadIds.has(item.id)||item?._deleted===true){if(isAdmin()&&item?._deleted===true&&!db.deletedLeads.some(x=>x.id===item.id))db.deletedLeads.push(item);return false;}return true;});
    db.followups=(db.followups||[]).filter(item=>!archivedLeadIds.has(item.lead));
    db.leads=(db.leads||[]).filter(item=>{if(item?._deleted===true){cachedArchivedIds.add(item.id);if(isAdmin()&&!db.deletedLeads.some(x=>x.id===item.id))db.deletedLeads.push(item);return false;}return true;});
    if(!isAdmin())db.deletedLeads=[];
    if(cachedArchivedIds.size)db.followups=(db.followups||[]).filter(item=>!cachedArchivedIds.has(item.lead));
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
      if(!owner&&['followups','visits','bookings'].includes(key)){
        const lead=(db.leads||[]).find(x=>x.id===item.lead);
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
    safeCacheSave(db);
    window.srCloudPersist=persist;window.srCloudDelete=deleteRecord;window.srCloudRestoreLead=restoreLead;ready=true;window.srCloudReady=true;
    try{await flushDeletes()}catch(err){console.warn('Pending CRM deletes will retry:',err.message)}
    const loadedCount=data.length;
    // Do not hold the login screen open while uploading old local records.
    // Background migration is safe: only records owned by this user/Admin are queued.
    const backgroundUpload=async()=>{
      const missing=[];let skippedLocal=0;
      for(const [key,type] of Object.entries(types))for(const item of db[key]){
        if(seen.has(item.id))continue;
        const ownerId=ownerFor(key,item,db);
        if(!canWriteOwner(ownerId)||(item.created_by&&item.created_by!==user.id&&!isAdmin())){skippedLocal++;continue;}
        missing.push({id:item.id,record_type:type,payload:item,owner_id:ownerId,created_by:user.id,updated_at:new Date().toISOString()});
      }
      if(missing.length){
        const {error:upErr}=await client.from('crm_records').upsert(missing,{onConflict:'id'});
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
              if(key==='leads'&&payload._deleted===true){if(isAdmin()&&!db.deletedLeads.some(x=>x.id===row.id))db.deletedLeads.push(payload);continue;}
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
  window.srCloudInit=init;
  window.addEventListener('online',async()=>{if(!ready||!window.srDb)return;try{await flushDeletes()}catch(err){console.warn('Pending CRM deletes still waiting:',err.message)}try{await persist(window.srDb)}catch(err){console.warn('CRM cloud sync retry failed:',err.message)}});
})();