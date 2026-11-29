import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = path => fs.readFileSync(path, 'utf8');
const auth = read('auth.js');
const cloud = read('cloud-sync.js');
const registerPush = read('supabase/functions/register-push-device/index.ts');
const delivery = read('supabase/functions/deliver-crm-push/index.ts');
const roles = read('supabase/role_access_migration.sql');
const hardening = read('supabase/final_hardening_migration.sql');
const workflow = read('.github/workflows/android-apk.yml');
const fcmDeployWorkflow = read('.github/workflows/supabase-fcm-deploy.yml');
const singleStaffReset = read('supabase/functions/admin-reset-staff-password/index.ts');

test('auth session verifies active staff profile', () => {
  assert.match(auth, /from\('profiles'\)\.select\('full_name,role,is_active,employee_code'\)/);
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
  assert.match(cloud, /function safeCacheSave\(db\)\{try\{localStorage\.setItem/);
  assert.match(cloud, /CRM local cache save failed; cloud remains primary/);
  assert.equal((cloud.match(/safeCacheSave\(db\);/g)||[]).length, 2);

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
    const q={select(){return q},eq(){return Promise.resolve({data:profiles,error:null})},order(){return q},range(){return Promise.resolve({data:[],error:null})},upsert(){return Promise.resolve({error:null})},delete(){return q}};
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
  assert.match(workflow, /actions\/upload-artifact@v6/);
  assert.doesNotMatch(workflow, /actions\/upload-artifact@v5/);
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
  assert.match(read('sw.js'), /sr-crm-v46/);
});

test('security-definer privilege hardening migration restricts public RPC and preserves authenticated helpers', () => {
  const sql = read('supabase/security_definer_function_privilege_hardening.sql');
  assert.match(sql, /revoke execute on function public[.]sr_notify_admins/);
  assert.match(sql, /from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public[.]can_access_lead[(]uuid[)] to authenticated/);
  assert.match(sql, /grant execute on function public[.]is_admin[(][)] to authenticated/);
  assert.match(sql, /grant execute on function public[.]is_admin[(][)] to service_role/);
});


test('Supabase auth persists sessions and refreshes tokens until explicit logout', () => {
  assert.match(auth, /persistSession:true/);
  assert.match(auth, /autoRefreshToken:true/);
  assert.match(auth, /storage:window\.localStorage/);
  assert.match(auth, /storageKey:'sr-developers-crm-auth'/);
  assert.match(auth, /client\.auth\.signOut\(\)/);
});


const prSourceWorkflow = read('.github/workflows/pr-source-regression.yml');

test('branch-scoped regression workflow is read-only and non-deploying', () => {
  assert.ok(prSourceWorkflow.includes('branches:\n      - fix/pin-fcm-deploy-cli-20261128'));
  assert.ok(prSourceWorkflow.includes('pull_request:\n    branches: [main]'));
  assert.ok(prSourceWorkflow.includes('workflow_dispatch:'));
  assert.ok(prSourceWorkflow.includes('permissions:\n  contents: read'));
  assert.ok(prSourceWorkflow.includes('node --test tests/*.test.js'));
  assert.doesNotMatch(prSourceWorkflow, /supabase functions deploy/);
  assert.doesNotMatch(prSourceWorkflow, /secrets\./);
  assert.doesNotMatch(prSourceWorkflow, /pull_request_target:/);
});

test('FCM deployment workflow pins Supabase CLI and remains manually triggered', () => {
  assert.match(fcmDeployWorkflow, /workflow_dispatch:/);
  assert.match(fcmDeployWorkflow, /supabase\/setup-cli@v1/);
  assert.match(fcmDeployWorkflow, /version:\s*2\.63\.0/);
  assert.doesNotMatch(fcmDeployWorkflow, /supabase@latest/);
  assert.match(fcmDeployWorkflow, /supabase functions deploy register-push-device/);
  assert.match(fcmDeployWorkflow, /supabase functions deploy deliver-crm-push/);
  assert.doesNotMatch(fcmDeployWorkflow, /^\s{2}(?:push|pull_request|schedule):/m);
});

test('single-staff password reset blocks admin and inactive targets before mutation', () => {
  assert.match(singleStaffReset, /select\("id,full_name,employee_code,phone,is_active,role"\)/);
  assert.match(singleStaffReset, /adminProfile\?\.role !== "admin" \|\| adminProfile\?\.is_active !== true/);
  assert.match(singleStaffReset, /target\.role === "admin"/);
  assert.match(singleStaffReset, /target\.is_active !== true/);
  const adminGuard = singleStaffReset.indexOf('target.role === "admin"');
  const inactiveGuard = singleStaffReset.indexOf('target.is_active !== true');
  const mutation = singleStaffReset.indexOf('admin.auth.admin.updateUserById');
  assert.ok(adminGuard >= 0 && inactiveGuard >= 0 && mutation > adminGuard && mutation > inactiveGuard);
});
