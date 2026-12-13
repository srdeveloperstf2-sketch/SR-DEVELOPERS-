import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';

const read = path => fs.readFileSync(path, 'utf8');
const auth = read('auth.js');
const cloud = read('cloud-sync.js');
const registerPush = read('supabase/functions/register-push-device/index.ts');
const delivery = read('supabase/functions/deliver-crm-push/index.ts');
const roles = read('supabase/role_access_migration.sql');
const hardening = read('supabase/final_hardening_migration.sql');
const workflow = read('.github/workflows/android-apk.yml');
const signedWorkflow = read('.github/workflows/android-signed-release.yml');

test('Indian mobile normalization accepts supported formats and rejects malformed numbers', () => {
  const app = read('app.js');
  const helperStart=app.indexOf('function normalizeIndianMobile(value){');
  const helperEnd=app.indexOf('\nfunction leadOptions',helperStart);
  const declaration=helperStart>=0&&helperEnd>helperStart?app.slice(helperStart,helperEnd):'';
  assert.ok(declaration, 'lead form uses the shared Indian mobile normalizer');
  const normalize = vm.runInNewContext(`${declaration}; normalizeIndianMobile`);
  assert.equal(normalize('9876543210'), '9876543210');
  assert.equal(normalize('09876543210'), '9876543210');
  assert.equal(normalize('+91 98765-43210'), '9876543210');
  assert.equal(normalize('12345'), '');
  assert.equal(normalize('0091 9876543210'), '');
});

test('lead creation blocks cached duplicates without saving and permits a new normalized mobile', () => {
  const app = read('app.js');
  const helperStart=app.indexOf('function normalizeIndianMobile(value){');
  const helperEnd=app.indexOf('\nfunction leadOptions',helperStart);
  const declaration=app.slice(helperStart,helperEnd);
  const start = app.indexOf("$('leadForm').onsubmit=e=>{");
  const end = app.indexOf('\n};', start);
  assert.ok(start >= 0 && end > start, 'lead submit handler is present');
  const handler = app.slice(start, end + 3);
  const run = ({phone, leads=[], actor={id:'admin-1',role:'admin',full_name:'Test Admin'}, directory=[], assigned=''}) => {
    const alerts=[];
    const fields={lName:{value:'Test Lead'},lPhone:{value:phone,focusCount:0,focus(){this.focusCount++}},lAssigned:{value:assigned,trim(){return this.value.trim()}}};
    const form={resetCount:0,reset(){this.resetCount++}};
    const db={leads};
    let saves=0;
    const context={
      window:{srCurrentProfile:actor,srEmployeeDirectory:directory},
      db,crypto:{randomUUID:()=>`new-${db.leads.length}`},today:()=> '2026-12-13',
      normalizeIndianMobile:vm.runInNewContext(`${declaration}; normalizeIndianMobile`),
      $:id=>id==='leadForm'?form:(fields[id]||(fields[id]={value:''})),
      alert:message=>alerts.push(message),setDefaultPlannerTimes(){},save(){saves++},render(){},
    };
    vm.runInNewContext(handler,context);
    context.$('leadForm').onsubmit({preventDefault(){},target:form});
    return {alerts,db,fields,form,saves};
  };

  const duplicate=run({phone:'09876543210',leads:[{id:'existing',phone:'+91 9876543210'}]});
  assert.equal(duplicate.db.leads.length,1);
  assert.equal(duplicate.saves,0);
  assert.equal(duplicate.form.resetCount,0);
  assert.equal(duplicate.fields.lPhone.focusCount,1);
  assert.match(duplicate.alerts[0],/पहले से मौजूद/);

  const malformed=run({phone:'12345'});
  assert.equal(malformed.db.leads.length,0);
  assert.equal(malformed.saves,0);

  const fresh=run({phone:'+91 98765-43210'});
  assert.equal(fresh.db.leads.length,1);
  assert.equal(fresh.db.leads[0].phone,'+91 98765-43210');
  assert.equal(fresh.saves,1);
});

test('lead assignment stays within Admin, Manager, Team Leader and Executive authority', () => {
  const directory=[
    {id:'admin-1',full_name:'Admin',role:'admin',is_active:true},
    {id:'manager-1',full_name:'Manager',role:'manager',is_active:true},
    {id:'leader-1',full_name:'Leader',role:'team_leader',is_active:true},
    {id:'sales-1',full_name:'Executive',role:'sales_executive',is_active:true},
    {id:'manager-report',full_name:'Manager Report',manager_id:'manager-1',team_leader_id:'leader-1',is_active:true},
    {id:'other-report',full_name:'Other Report',manager_id:'other-manager',team_leader_id:'other-leader',is_active:true},
  ];
  const run=(actor,name)=>{
    const result=(()=>{
      const app=read('app.js');
      const helperStart=app.indexOf('function normalizeIndianMobile(value){');
      const helperEnd=app.indexOf('\nfunction leadOptions',helperStart);
      const declaration=app.slice(helperStart,helperEnd);
      const start=app.indexOf("$('leadForm').onsubmit=e=>{");
      const end=app.indexOf('\n};',start);
      const handler=app.slice(start,end+3), alerts=[], form={}, fields={lName:{value:'Test Lead'},lPhone:{value:'9876543201',focus(){}},lAssigned:{value:name,trim(){return this.value.trim()}}};
      const db={leads:[]};
      const context={window:{srCurrentProfile:actor,srEmployeeDirectory:directory},db,crypto:{randomUUID:()=> 'lead-id'},today:()=> '2026-12-13',normalizeIndianMobile:vm.runInNewContext(`${declaration}; normalizeIndianMobile`),$:(id)=>id==='leadForm'?form:(fields[id]||(fields[id]={value:''})),alert:m=>alerts.push(m),setDefaultPlannerTimes(){},save(){},render(){}};
      vm.runInNewContext(handler,context);
      form.onsubmit({preventDefault(){},target:{reset(){}}});
      return {record:db.leads[0],alerts};
    })();
    return result.record;
  };
  assert.equal(run(directory[0],'Other Report').owner_id,'other-report','Admin may choose an active profile');
  assert.equal(run(directory[1],'Manager Report').owner_id,'manager-report','Manager may assign within direct reports');
  assert.equal(run(directory[1],'Other Report').owner_id,'manager-1','Manager cannot assign outside their scope');
  assert.equal(run(directory[2],'Manager Report').owner_id,'manager-report','Team Leader may assign within their team');
  assert.equal(run(directory[2],'Other Report').owner_id,'leader-1','Team Leader cannot assign outside their team');
  assert.equal(run(directory[3],'Other Report').owner_id,'sales-1','Sales Executive can only assign to self');
});

test('auth session verifies active staff profile', () => {
  assert.match(auth, /from\('profiles'\)\.select\('full_name,role,designation,is_active,employee_code'\)/);
  assert.match(auth, /sr-auth-ready/);
});

test('RLS role helpers enforce active admin and scoped lead access', () => {
  assert.match(roles, /p\.role='admin' and p\.is_active=true/);
  assert.match(roles, /create or replace function public\.can_access_lead/);
  assert.match(roles, /l\.assigned_to=auth\.uid\(\)/);
  assert.match(roles, /create policy leads_read_scope/);
});

test('team-leader and manager access uses recursive reporting scope', () => {
  assert.match(hardening, /create or replace function public\.is_in_my_team/);
  assert.match(hardening, /with recursive team\(id\)/);
  assert.match(hardening, /create policy crm_records_read_scope/);
  assert.match(hardening, /owner_id=auth\.uid\(\)/);
});

test('cloud sync cache quota failures do not abort initialization', async () => {
  assert.match(cloud, /select\('id,employee_code,full_name,role,designation,manager_id,team_leader_id,is_active'\)/);
  assert.match(cloud, /function safeCacheSave\(db\)\{try\{localStorage\.setItem/);
  assert.match(cloud, /CRM local cache save failed; cloud remains primary/);
  assert.ok((cloud.match(/safeCacheSave\(db\);/g)||[]).length >= 3, 'cache updates use the non-fatal safeCacheSave wrapper');

  const events=[];
  const profiles=[{id:'test-user',full_name:'Test User',role:'sales_executive',is_active:true}];
  const window={
    addEventListener(){},
    dispatchEvent(event){events.push(event.type)},
    srRender:undefined
  };
  const localStorage={
    getItem(){return '{}'},
    setItem(){throw new Error('QuotaExceededError')}
  };
  class FakeCustomEvent{constructor(type,options={}){this.type=type;this.detail=options.detail}}
  vm.runInNewContext(cloud,{window,localStorage,CustomEvent:FakeCustomEvent,console,setTimeout(){return 0}});
  const client={from(table){
    const q={select(){return q},eq(){return q},in(){return Promise.resolve({data:[],error:null})},order(){return q},range(){return Promise.resolve({data:[],error:null})},upsert(){return Promise.resolve({error:null})},delete(){return q},then(resolve,reject){return Promise.resolve({data:profiles,error:null,count:0}).then(resolve,reject)}};
    return q;
  }};
  const result=await window.srCloudInit(client,{id:'test-user'},profiles[0]);
  assert.equal(result.loaded,0);
  assert.equal(window.srCloudReady,true);
  assert.ok(events.includes('sr-local-storage-full'));
});

test('cloud sync does not upload inaccessible owner records', () => {
  assert.match(cloud, /const canWriteOwner=ownerId=>!!ownerId/);
  assert.match(cloud, /if\(!canWriteOwner\(ownerId\)\)continue/);
  assert.match(cloud, /Fail closed if a parent lead is not hydrated/);
});

test('device token endpoint validates login and active profile', () => {
  assert.match(registerPush, /auth\.getUser\(\)/);
  assert.match(registerPush, /Active CRM staff account required/);
  assert.match(registerPush, /token\.length<40\|\|token\.length>4096/);
});

test('FCM dispatcher requires secret and bounded retry queue', () => {
  assert.match(delivery, /x-cron-secret/);
  assert.match(delivery, /req\.headers\.get\("x-cron-secret"\)!==secret/);
  assert.match(delivery, /\.lt\("attempts",8\)/);
  assert.match(delivery, /FCM OAuth failed/);
  assert.match(delivery, /fcmStatus==="UNREGISTERED"/);
  assert.doesNotMatch(delivery, /res\.status===404\|\|res\.status===400/);
});

test('Android workflow validates code, Firebase config and artifact', () => {
  assert.match(workflow, /node --check push-client\.js/);
  assert.match(workflow, /GOOGLE_SERVICES_JSON_BASE64/);
  assert.match(workflow, /in\.srdevelopers\.crm/);
  assert.match(workflow, /assembleDebug/);
  assert.match(workflow, /actions\/upload-artifact@v5/);
});

test('signed Android release is manual, versioned, signed and uploads APK plus AAB', () => {
  assert.match(signedWorkflow, /workflow_dispatch:/);
  assert.doesNotMatch(signedWorkflow, /push:\s*\n\s*branches:\s*\[main\]/);
  assert.match(signedWorkflow, /android_version_code:/);
  assert.match(signedWorkflow, /configure-android-release\.mjs/);
  assert.match(signedWorkflow, /assembleRelease bundleRelease/);
  assert.match(signedWorkflow, /\/apksigner" verify/);
  assert.match(signedWorkflow, /jarsigner -verify -verbose -certs/);
  assert.match(signedWorkflow, /manifest application-id/);
  assert.match(signedWorkflow, /manifest version-code/);
  assert.match(signedWorkflow, /manifest version-name/);
  assert.match(signedWorkflow, /actions\/upload-artifact@v4/);
  assert.match(signedWorkflow, /app-release\.apk/);
  assert.match(signedWorkflow, /app-release\.aab/);
  assert.match(signedWorkflow, /crm-refresh\.css crm-refresh\.js fcm-config-status\.js/);
  assert.match(signedWorkflow, /window\.SR_FCM_CONFIGURED=true/);
  assert.match(signedWorkflow, /GOOGLE_SERVICES_JSON_BASE64/);
});

test('Android packages include the new refresh UI assets and safe default FCM status', () => {
  assert.match(workflow, /crm-refresh\.css crm-refresh\.js fcm-config-status\.js/);
  assert.match(workflow, /window\.SR_FCM_CONFIGURED=false/);
  assert.match(read('sw.js'), /crm-refresh\.js/);
  assert.match(read('sw.js'), /crm-refresh\.css/);
  assert.match(read('fcm-config-status.js'), /window\.SR_FCM_CONFIGURED\s*=\s*false/);
});

test('Android release configuration rejects unsafe version codes and pins reviewed identity', () => {
  const script = path.resolve('scripts/configure-android-release.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sr-crm-android-release-'));
  try {
    fs.mkdirSync(path.join(root, 'android', 'app'), { recursive: true });
    fs.writeFileSync(path.join(root, 'capacitor.config.json'), JSON.stringify({ appId: 'in.srdevelopers.crm' }));
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '1.0.0' }));
    const gradlePath = path.join(root, 'android', 'app', 'build.gradle');
    fs.writeFileSync(gradlePath, 'android {\n defaultConfig {\n  applicationId "in.srdevelopers.crm"\n  versionCode 1\n  versionName "1.0"\n }\n}\n');

    const invalid = spawnSync(process.execPath, [script], { cwd: root, env: { ...process.env, ANDROID_VERSION_CODE: '0; echo unsafe' }, encoding: 'utf8' });
    assert.notEqual(invalid.status, 0);
    assert.match(fs.readFileSync(gradlePath, 'utf8'), /versionCode 1/);
    const tooLarge = spawnSync(process.execPath, [script], { cwd: root, env: { ...process.env, ANDROID_VERSION_CODE: '2100000001' }, encoding: 'utf8' });
    assert.notEqual(tooLarge.status, 0);

    const valid = spawnSync(process.execPath, [script], { cwd: root, env: { ...process.env, ANDROID_VERSION_CODE: '12' }, encoding: 'utf8' });
    assert.equal(valid.status, 0, valid.stderr);
    const configured = fs.readFileSync(gradlePath, 'utf8');
    assert.match(configured, /applicationId "in\.srdevelopers\.crm"/);
    assert.match(configured, /versionCode 12/);
    assert.match(configured, /versionName "1\.0\.0"/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Supabase live preflight report is read-only and checks critical backend gates', () => {
  const preflight = read('supabase/live_preflight_readonly.sql');
  assert.match(preflight, /READ-ONLY/);
  assert.match(preflight, /push_device_tokens/);
  assert.match(preflight, /crm_push_jobs/);
  assert.match(preflight, /Duplicate active plot\/unit bookings/);
  assert.match(preflight, /FCM cron schedule/);
  assert.match(preflight, /Security helper public/);
});

test('Notification badge refreshes from database instead of stale incrementing', () => {
  const notifications = read('notifications.js');
  assert.match(notifications, /Re-query authoritative unread rows/);
  assert.match(notifications, /\.on\('postgres_changes'.*load\(\)/s);
});

test('FCM dispatcher recovers processing jobs with missing claim timestamp', () => {
  assert.match(delivery, /claimed_at\.is\.null,claimed_at\.lt\./);
});

test('FCM cron setup uses Supabase Vault and schedules a single named job', () => {
  const setupSql = read('supabase/fcm_cron_setup.sql');
  assert.match(setupSql, /crm_project_url/);
  assert.match(setupSql, /crm_push_dispatch_secret/);
  assert.match(setupSql, /cron\.schedule/);
  assert.match(setupSql, /deliver-crm-push/);
  assert.match(setupSql, /net\.http_post/);
  assert.match(setupSql, /Vault entries/);
});

test('Supabase Edge Function gateway auth config', () => {
  const cfg = read('supabase/config.toml');
  assert.match(cfg, /\[functions\.deliver-crm-push\]\s+verify_jwt = false/);
  assert.match(cfg, /\[functions\.register-push-device\]\s+verify_jwt = true/);
});

test('employee login accepts common stored phone formats', () => {
  const loginFn = read('supabase/functions/login-with-employee-code/index.ts');
  assert.match(loginFn, /const phoneVariants = mobile \? \[mobile, mobile\.slice\(1\), mobile\.slice\(2\), digits/);
  assert.match(loginFn, /\.in\("phone", phoneVariants\)/);
  assert.match(loginFn, /\.ilike\("employee_code", code\)/);
});

test('push token is persisted for server-side logout revocation', () => {
  const push = read('push-client.js');
  assert.ok(push.includes('sr.crm.push.token'));
  assert.ok(push.includes('call("revoke",t)'));
  assert.ok(push.includes('native.unregister()'));
});

test('native push registration is disabled when Firebase config is absent', () => {
  const push = read('push-client.js');
  const html = read('index.html');
  const workflow = read('.github/workflows/android-apk.yml');
  assert.match(push, /SR_FCM_CONFIGURED!==true/);
  assert.match(html, /fcm-config-status\.js/);
  assert.match(workflow, /SR_FCM_CONFIGURED=true/);
  assert.match(workflow, /SR_FCM_CONFIGURED=false/);
});

test('auth emits readiness once and native app skips service-worker registration', () => {
  const authCode = read('auth.js');
  const html = read('index.html');
  assert.equal((authCode.match(/sr-auth-ready/g)||[]).length, 2); // one in showApp; one comment only
  assert.match(html, /!window\.Capacitor\?\.isNativePlatform\?\./);
  assert.match(read('sw.js'), /sr-crm-v49/);
});

test('security-definer privilege hardening migration restricts public RPC and preserves authenticated helpers', () => {
  const sql = read('supabase/security_definer_function_privilege_hardening.sql');
  assert.match(sql, /revoke execute on function public[.]sr_notify_admins/);
  assert.match(sql, /from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public[.]can_access_lead[(]uuid[)] to authenticated/);
  assert.match(sql, /grant execute on function public[.]is_admin[(][)] to authenticated/);
  assert.match(sql, /grant execute on function public[.]is_admin[(][)] to service_role/);
});



test('deleted leads are archived for admin and never hard-deleted by normal lead removal', () => {
  const archive = read('supabase/deleted_leads_archive_migration.sql');
  const app = read('app.js');
  assert.match(archive, /create table if not exists public\.crm_deleted_records/);
  assert.match(archive, /public\.is_admin\(\)/);
  assert.match(archive, /public\.is_in_my_team\(v_row\.owner_id\)/);
  assert.match(archive, /create table if not exists public\.crm_record_tombstones/);
  assert.match(archive, /prevent_crm_record_tombstone_resurrection/);
  assert.match(cloud, /crm_record_tombstones/);
  assert.match(cloud, /deletedLeadIds\.has\(item\.id\)/);
  assert.match(cloud, /key==='leads'&&deletedLeadIds\.has\(item\.id\)\)continue/);
  assert.match(cloud, /count:'exact',head:true/);
  assert.match(cloud, /postgres_changes/);
  assert.match(cloud, /event\?\.eventType==='DELETE'/);
  assert.match(cloud, /postgres_changes/);
  assert.match(cloud, /event\?\.eventType==='DELETE'/);
  assert.match(archive, /create or replace function public\.restore_crm_record/);
  assert.match(archive, /grant execute on function public\.restore_crm_record\(uuid\) to authenticated/);
  assert.match(cloud, /client\.rpc\('archive_crm_record'/);
  assert.match(cloud, /window\.srCloudListArchivedLeads=listArchivedLeads/);
  assert.match(cloud, /window\.srCloudRestoreArchivedLead=restoreArchivedLead/);
  assert.match(cloud, /async function restoreArchivedLead\(archiveId\)[\s\S]*?if\(!ready\|\|!client\|\|!isAdmin\(\)\)throw new Error\('Admin access required'\)/);
  assert.match(app, /window\.srRefreshArchivedLeads=async/);
  assert.match(app, /window\.srRestoreArchivedLead=async/);
  assert.match(app, /data-archive-id=/);
  assert.match(app, /archivedLeadsPanel/);
});

test('Admin archived-lead recovery calls the guarded cloud RPC and refreshes CRM state', async () => {
  const app = read('app.js');
  const start = app.indexOf('window.srRestoreArchivedLead=async archiveId=>{');
  const end = app.indexOf('\n};', start);
  assert.ok(start >= 0 && end > start, 'Admin recovery handler is present');
  const declaration = app.slice(start, end + 3);
  const calls = { restore: [], refresh: 0, archiveRefresh: 0, render: 0, alerts: [], confirms: 0 };
  const context = {
    window: {
      srCurrentProfile: { role: 'admin' },
      srArchivedLeadCache: [{ archive_id: 'archive-1', record_id: 'lead-1', payload: { name: 'Test Lead' } }],
      srCloudRestoreArchivedLead: async id => { calls.restore.push(id); return 'lead-1'; },
      srCloudRefresh: async () => { calls.refresh++; },
      srRefreshArchivedLeads: async () => { calls.archiveRefresh++; },
      srRender: () => { calls.render++; }
    },
    alert: message => calls.alerts.push(message),
    confirm: () => { calls.confirms++; return true; }
  };
  vm.runInNewContext(declaration, context);
  assert.equal(await context.window.srRestoreArchivedLead('archive-1'), 'lead-1');
  assert.deepEqual(calls.restore, ['archive-1']);
  assert.equal(calls.refresh, 1);
  assert.equal(calls.archiveRefresh, 1);
  assert.equal(calls.render, 1);
  assert.equal(calls.confirms, 1);

  const denied = { ...context, window: { ...context.window, srCurrentProfile: { role: 'sales_executive' } } };
  vm.runInNewContext(declaration, denied);
  assert.equal(await denied.window.srRestoreArchivedLead('archive-1'), false);
  assert.equal(calls.restore.length, 1, 'non-Admin role never reaches the restore RPC');
  assert.equal(calls.confirms, 1, 'non-Admin role is rejected before any confirmation prompt');
});

test('Supabase auth persists sessions and refreshes tokens until explicit logout', () => {
  assert.match(auth, /persistSession:true/);
  assert.match(auth, /autoRefreshToken:true/);
  assert.match(auth, /storage:window\.localStorage/);
  assert.match(auth, /storageKey:'sr-developers-crm-auth'/);
  assert.match(auth, /client\.auth\.signOut\(\)/);
});

test('employee ID and designation are visible in session and staff directory', () => {
  const staff = read('staff-control.js');
  const html = read('index.html');
  assert.match(auth, /profile\.designation/);
  assert.match(auth, /profile\.employee_code/);
  assert.match(staff, /Employee ID:/);
  assert.match(staff, /p\.designation/);
  assert.match(html, /Employee ID/);
});

test('login-critical cloud reads run in parallel and nonessential work is deferred', () => {
  const initStart=cloud.indexOf('const [profilesResult,deletedFirst,first]=await Promise.all([');
  assert.ok(initStart>=0,'profiles, tombstones and first CRM page should load concurrently');
  assert.match(cloud,/const \[profilesResult,deletedFirst,first\]=await Promise\.all\(\[/);
  assert.match(cloud,/setTimeout\(async\(\)=>\{\s*try\{await flushDeletes\(\)\}/);
  assert.ok(cloud.indexOf('setTimeout(async()=>{\\n      try{await flushDeletes') < cloud.indexOf('const loadedCount=data.length'));
});
