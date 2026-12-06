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
  assert.match(workflow, /actions\/upload-artifact@v5/);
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
  assert.match(read('sw.js'), /sr-crm-v48/);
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


test('SRD Master Agent remains Admin-only and listens for authenticated session readiness', () => {
  const html = read('index.html');
  const agent = read('srd-master-agent.js');
  assert.match(html, /data-tab="master-ai" class="admin-only" hidden/);
  assert.match(html, /id="master-ai" class="view admin-only" hidden/);
  assert.match(html, /srd-master-agent\.js/);
  assert.match(agent, /sr-auth-ready/);
  assert.match(agent, /sr-auth-logout/);
  assert.match(agent, /role\|\|''\)\.trim\(\)\.toLowerCase\(\)==='admin'/);
});

test('SRD Master Agent Phase 1 is local-only, read-only, and has no external execution calls', () => {
  const agent = read('srd-master-agent.js');
  assert.match(agent, /srd_master_agent_tasks_v1/);
  assert.match(agent, /Read-only CRM Snapshot/);
  assert.doesNotMatch(agent, /fetch\s*\(/);
  assert.doesNotMatch(agent, /\.from\s*\(/);
  assert.doesNotMatch(agent, /\.update\s*\(/);
  assert.doesNotMatch(agent, /\.delete\s*\(/);
});

test('Android build validates and packages the SRD Master Agent assets', () => {
  assert.match(workflow, /node --check srd-master-agent\.js/);
  assert.match(workflow, /srd-master-agent\.css srd-master-agent\.js/);
});


test('Master Agent reads only role-filtered cloud-hydrated CRM data', () => {
  const agent = read('srd-master-agent.js');
  assert.match(agent, /window\.srCloudReady/);
  assert.match(agent, /window\.srDb/);
  assert.doesNotMatch(agent, /JSON\.parse\(localStorage\.getItem\('srcrm_v11'/);
});

test('Sales and Marketing agents require ready cloud data and do not call external services', () => {
  const specialists = read('srd-specialist-agents.js');
  assert.match(specialists, /function sales\(/);
  assert.match(specialists, /function marketing\(/);
  assert.match(specialists, /window\.srCloudReady&&window\.srCloudFullyHydrated&&window\.srDb/);
  assert.match(specialists, /profile&&isAdmin\(profile\)&&window\.srCloudReady/);
  assert.match(specialists, /overdue/);
  assert.match(specialists, /Project-wise visible lead counts/);
  assert.doesNotMatch(specialists, /fetch\s*\(/);
  assert.doesNotMatch(specialists, /\.from\s*\(/);
});

test('Android workflow and PWA cache include both specialist agents', () => {
  assert.match(workflow, /node --check srd-specialist-agents\.js/);
  assert.match(workflow, /srd-specialist-agents\.css srd-specialist-agents\.js/);
  assert.match(read('sw.js'), /srd-specialist-agents\.js/);
  assert.match(read('index.html'), /id="srdSalesRun"/);
  assert.match(read('index.html'), /id="srdMarketingRun"/);
});


test('Local AI compatibility check is opt-in and never downloads or calls a remote model', () => {
  const agent = read('srd-master-agent.js');
  const html = read('index.html');
  assert.match(agent, /navigator\.gpu/);
  assert.match(agent, /requestAdapter/);
  assert.match(agent, /checkLocalModelCapability/);
  assert.match(html, /id="srdAiModelCheck"/);
  assert.doesNotMatch(agent, /fetch\s*\(/);
});


test('Master AI and specialist agents wait for complete paginated cloud hydration', () => {
  const cloud = read('cloud-sync.js');
  const master = read('srd-master-agent.js');
  const specialists = read('srd-specialist-agents.js');
  assert.match(cloud, /window\.srCloudFullyHydrated=false/);
  assert.match(cloud, /window\.srCloudFullyHydrated=true/);
  assert.match(master, /window\.srCloudFullyHydrated/);
  assert.match(specialists, /window\\.srCloudFullyHydrated/);
});
