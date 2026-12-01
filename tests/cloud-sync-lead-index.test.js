import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../cloud-sync.js',import.meta.url),'utf8');

function ownerBlockSafe(s){const start=s.indexOf('function ownerFor('),end=s.indexOf('const isAdmin=',start);return s.slice(start,end);}
function visibleBlockSafe(s){const start=s.indexOf('const visibleOwner='),end=s.indexOf('for(const cached',start);return s.slice(start,end);}

test('child-record ownership uses indexed lead lookups instead of repeated scans',()=>{
  const ownerBlock=ownerBlockSafe(source);
  assert.match(ownerBlock,/leadById\.get\(item\.lead\)/);
  assert.doesNotMatch(ownerBlock,/\.find\s*\(/);
  const visibleBlock=visibleBlockSafe(source);
  assert.match(visibleBlock,/leadById\.get\(item\.lead\)/);
  assert.doesNotMatch(visibleBlock,/\.find\s*\(/);
  assert.match(source,/function indexLeads\(leads\)\{const index=new Map\(\);for\(const lead of leads\|\|\[\]\)\{if\(lead\?\.id&&!index\.has\(lead\.id\)\)index\.set\(lead\.id,lead\);\}return index;\}/);
  assert.match(source,/leadById=indexLeads\(db\.leads\);/);
  assert.equal((source.match(/if\(key==='leads'\)leadById\.set\(row\.id,payload\);/g)||[]).length,2,'initial and background hydration refresh the index');
  assert.match(source,/if\(cached\.key==='leads'\)leadById\.set\(cached\.item\.id,cached\.item\);/);
});

test('lead index preserves first cached duplicate and resolves child owners fail-closed',()=>{
  const indexStart=source.indexOf('function indexLeads(');
  const indexEnd=source.indexOf('function ownerFor(',indexStart);
  assert.ok(indexStart>=0&&indexEnd>indexStart,'indexLeads helper exists');
  const indexLeads=vm.runInNewContext(source.slice(indexStart,indexEnd).trim()+';indexLeads',{Map});
  const lead={id:'lead-1',owner_id:'owner-1',assigned:'Team A'};
  const duplicate={id:'lead-1',owner_id:'owner-2'};
  const missingParent={id:'lead-2',owner_id:null};
  const index=indexLeads([lead,duplicate,missingParent]);
  assert.equal(index.get('lead-1'),lead,'first duplicate keeps prior array.find semantics');
  assert.equal(index.get('lead-2'),missingParent);

  const ownerFor=vm.runInNewContext(ownerBlockSafe(source)+';ownerFor',{leadById:index,profileByName:new Map(),user:{id:'current'}});
  assert.equal(ownerFor('followups',{lead:'lead-1'},{}),'owner-1');
  assert.equal(ownerFor('followups',{lead:'missing'},{}),null,'missing lead is not reassigned');

  const visibleOwner=vm.runInNewContext(visibleBlockSafe(source)+';visibleOwner',{leadById:index,profileByName:new Map(),user:{id:'current'},accessibleOwnerIds:new Set(['current','owner-1']),isAdmin:()=>false});
  assert.equal(visibleOwner('followups',{lead:'lead-1'},{}),true);
  assert.equal(visibleOwner('followups',{lead:'missing'},{}),false,'unknown lead remains hidden');
});


test('deleted lead is removed from owner index before queued child sync',async()=>{
  const events=[];
  const user={id:'staff-1'};
  const profile={id:user.id,full_name:'Staff',role:'sales_executive',is_active:true};
  const lead={id:'lead-1',customer_name:'Customer',owner_id:user.id,created_by:user.id};
  const followup={id:'follow-1',lead:'lead-1',created_by:user.id};
  const initialRows=[
    {id:lead.id,record_type:'lead',payload:lead,owner_id:user.id,created_by:user.id},
    {id:followup.id,record_type:'followup',payload:followup,owner_id:null,created_by:user.id}
  ];
  const store=new Map();
  const localStorage={getItem(k){return store.has(k)?store.get(k):null},setItem(k,v){store.set(k,String(v))}};
  const window={srDb:{leads:[lead],followups:[followup]},addEventListener(){},dispatchEvent(e){events.push(e.type)},srRender(){}};
  class FakeCustomEvent{constructor(type,options={}){this.type=type;this.detail=options.detail}}
  const upserts=[];
  const client={from(table){
    let mode='select',eqCount=0;
    const q={
      select(){mode='select';return q},
      eq(){if(table==='profiles')return Promise.resolve({data:[profile],error:null});if(mode==='delete'){eqCount++;return eqCount===2?Promise.resolve({error:null}):q;}return q;},
      order(){return q},
      range(){return Promise.resolve({data:initialRows,error:null})},
      delete(){mode='delete';eqCount=0;return q},
      upsert(rows){upserts.push(rows);return Promise.resolve({error:null})}
    };
    return q;
  }};
  vm.runInNewContext(source,{window,localStorage,CustomEvent:FakeCustomEvent,console:{warn(){},error(){}},setTimeout(){return 0},crypto:{randomUUID(){return 'test-generated-id'}}});
  await window.srCloudInit(client,user,profile);
  window.srDb.leads=window.srDb.leads.filter(x=>x.id!=='lead-1');
  await window.srCloudDelete('leads','lead-1');
  await window.srCloudPersist(window.srDb);
  assert.equal(upserts.length,0,'orphaned child should not be uploaded using a deleted lead owner');
  assert.ok(events.includes('sr-cloud-delete-complete'));
});


test('persist rebuilds lead index so newly added leads sync their child activity',async()=>{
  const events=[];
  const user={id:'staff-1'};
  const profile={id:user.id,full_name:'Staff',role:'sales_executive',is_active:true};
  const store=new Map();
  const localStorage={getItem(k){return store.has(k)?store.get(k):null},setItem(k,v){store.set(k,String(v))}};
  const window={srDb:{leads:[],followups:[]},addEventListener(){},dispatchEvent(e){events.push(e.type)},srRender(){}};
  class FakeCustomEvent{constructor(type,options={}){this.type=type;this.detail=options.detail}}
  const upserts=[];
  const client={from(table){
    const q={
      select(){return q},
      eq(){if(table==='profiles')return Promise.resolve({data:[profile],error:null});return q},
      order(){return q},
      range(){return Promise.resolve({data:[],error:null})},
      delete(){return q},
      upsert(rows){upserts.push(rows);return Promise.resolve({error:null})}
    };
    return q;
  }};
  vm.runInNewContext(source,{window,localStorage,CustomEvent:FakeCustomEvent,console:{warn(){},error(){}},setTimeout(){return 0},crypto:{randomUUID(){return 'test-generated-id'}}});
  await window.srCloudInit(client,user,profile);
  const lead={id:'lead-new',owner_id:user.id,created_by:user.id,assigned:'Staff'};
  const followup={id:'followup-new',lead:lead.id,created_by:user.id,notes:'new lead follow-up'};
  window.srDb.leads.push(lead);
  window.srDb.followups.push(followup);
  await window.srCloudPersist(window.srDb);
  assert.ok(upserts.some(rows=>rows.some(row=>row.id==='followup-new'&&row.owner_id===user.id)),
    'follow-up for a lead created after init must be uploaded with its lead owner');
});


test('Cloud Sync regression workflow uses Node 24-compatible actions and disables package cache',()=>{
  const workflow=fs.readFileSync(new URL('../.github/workflows/cloud-sync-lead-owner-index-regression.yml',import.meta.url),'utf8');
  assert.ok(workflow.includes('actions/checkout@v5'));
  assert.ok(workflow.includes('actions/setup-node@v5'));
  assert.ok(workflow.includes('package-manager-cache: false'));
  assert.ok(!workflow.includes('actions/checkout@v4')&&!workflow.includes('actions/setup-node@v4'));
});
