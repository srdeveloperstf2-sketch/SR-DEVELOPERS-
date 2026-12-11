import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const sync=fs.readFileSync('cloud-sync.js','utf8');
const app=fs.readFileSync('app.js','utf8');
const html=fs.readFileSync('index.html','utf8');
const auth=fs.readFileSync('auth.js','utf8');

test('signed-in staff can refresh changed CRM rows without logging out',()=>{
  assert.match(html,/id="crmRefresh"/);
  assert.match(auth,/refreshButton\.hidden=false/);
  assert.match(app,/window\.srCloudRefresh\(\)/);
  assert.match(sync,/window\.srCloudRefresh=refreshFromCloud/);
  assert.match(sync,/\.gte\('updated_at',since\)/);
  assert.doesNotMatch(sync,/signOut\(|auth\.signOut/);
});

test('refresh applies staff visibility and archived-lead tombstones',()=>{
  assert.match(sync,/const canSee=\(key,item\)=>/);
  assert.match(sync,/accessibleOwnerIds\.has\(owner\)/);
  assert.match(sync,/deletedLeadIds\.has\(row\.id\)/);
  assert.match(sync,/crm_record_tombstones/);
});

test('refresh preserves changes arriving during a refresh for the next pass',()=>{
  assert.match(sync,/lastRefreshAt=refreshStartedAt/);
});

test('refresh button reports progress and always becomes usable again',()=>{
  assert.match(app,/crmRefreshButton\.disabled=true/);
  assert.match(app,/crmRefreshButton\.disabled=false/);
  assert.match(app,/sr-cloud-refresh-complete/);
});
