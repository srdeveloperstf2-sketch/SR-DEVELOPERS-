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
