import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html=fs.readFileSync('index.html','utf8');
const app=fs.readFileSync('app.js','utf8');
const sync=fs.readFileSync('cloud-sync.js','utf8');
const refresh=fs.readFileSync('crm-refresh.js','utf8');
const worker=fs.readFileSync('sw.js','utf8');
const fcm=fs.readFileSync('fcm-config-status.js','utf8');
const debugWorkflow=fs.readFileSync('.github/workflows/android-apk.yml','utf8');
const releaseWorkflow=fs.readFileSync('.github/workflows/android-signed-release.yml','utf8');

test('CRM refresh control performs cloud sync without reloading the page',()=>{
  assert.match(html,/id="crmRefresh"/);
  assert.match(html,/id="crmConnectionStatus"/);
  assert.match(html,/id="crmLastSynced"/);
  assert.match(html,/crm-refresh\.js\?v=/);
  assert.match(app,/window\.srCloudRefresh\(\)/);
  assert.match(sync,/sr-cloud-ready'.*userId:user\.id,syncedAt:/);
  assert.match(sync,/sr-cloud-refresh-complete'.*syncedAt:/);
  assert.doesNotMatch(refresh,/location\.(?:reload|replace)/);
  assert.match(refresh,/sr-cloud-refresh-complete/);
});

test('service worker caches the versioned CRM theme, FCM status, and refresh status scripts',()=>{
  assert.match(worker,/crm-premium\.css\?v=\d{8}-[a-z0-9]+/);
  assert.match(worker,/status-badges\.js\?v=20261214-1/);
  assert.match(worker,/fcm-config-status\.js\?v=20261213-fcm1/);
  assert.match(worker,/crm-refresh\.js\?v=20261213-syncstatus1/);
  assert.match(worker,/const C=['"]sr-crm-v\d+['"]/);
});

test('Firebase push stays disabled by default and enables only in a validated signed build',()=>{
  assert.match(fcm,/SR_FCM_CONFIGURED\s*=\s*false/);
  assert.match(debugWorkflow,/fcm-config-status\.js/);
  const validation=releaseWorkflow.indexOf('Require and validate Firebase config for production FCM');
  const enable=releaseWorkflow.indexOf("echo 'window.SR_FCM_CONFIGURED=true;' > www/fcm-config-status.js");
  assert.ok(validation>=0 && enable>validation,'release enables FCM only after validated config step');
  assert.match(debugWorkflow,/crm-premium\.css.*crm-refresh\.js.*fcm-config-status\.js/);
  assert.match(releaseWorkflow,/crm-premium\.css.*crm-refresh\.js.*fcm-config-status\.js/);
});
