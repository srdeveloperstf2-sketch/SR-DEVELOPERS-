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
const app = read('app.js');
const livePreflight = read('supabase/live_preflight_readonly.sql');
const bookingGuard = read('supabase/booking_duplicate_guard_migration.sql');
const publicTableHardening = read('supabase/public_table_privilege_hardening.sql');
const webhook = read('supabase/functions/timelinesai-webhook/index.ts');
const bulkStaffReset = read('supabase/functions/admin-reset-all-staff-logins/index.ts');
const prSourceWorkflow = read('.github/workflows/pr-source-regression.yml');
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

test('Android regression CI includes FCM deployment workflow-only changes', () => {
  const prTriggerSection = workflow.split('  push:')[0];
  assert.ok(prTriggerSection.includes('pull_request:'), 'Android workflow must define a pull_request path filter');
  assert.ok(prTriggerSection.includes('.github/workflows/supabase-fcm-deploy.yml'), 'FCM deploy workflow must be in the PR path filter');
  assert.match(fcmDeployWorkflow, /workflow_dispatch:/);
  const fcmTriggerSection = fcmDeployWorkflow.split('  permissions:')[0];
  assert.ok(!['  push:','  pull_request:','  schedule:'].some(trigger=>fcmTriggerSection.includes(trigger)), 'FCM deploy workflow must remain manual-only');
});

test('Supabase preflight is session-local and checks critical backend gates', () => {
  const preflight = read('supabase/live_preflight_readonly.sql');
  assert.match(preflight, /SESSION-LOCAL/);
  assert.match(preflight, /pg_temp\.srcrm_preflight_report/);
  assert.match(preflight, /create temporary table srcrm_preflight_report/);
  assert.doesNotMatch(preflight, /\b(?:alter|create|drop)\s+(?:table|index|policy|function|trigger)\s+public\./i);
  assert.doesNotMatch(preflight, /\b(?:delete|update|insert)\s+(?:from|into)\s+public\./i);
  assert.match(preflight, /push_device_tokens/);
  assert.match(preflight, /crm_push_jobs/);
  assert.match(preflight, /Duplicate active plot\/unit bookings/);
  assert.match(preflight, /FCM cron schedule/);
  assert.match(preflight, /Security helper public/);
});

test('live preflight verifies the automatic RLS DDL event trigger', () => {
  assert.match(livePreflight, /Automatic RLS DDL trigger/);
  assert.match(livePreflight, /pg_event_trigger/);
  assert.match(livePreflight, /evtname='ensure_rls'/);
  assert.match(livePreflight, /evtevent='ddl_command_end'/);
  assert.match(livePreflight, /evtenabled='O'/);
  assert.match(livePreflight, /p\.proname='rls_auto_enable'/);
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
  assert.ok(push.includes('call("revoke",t,{},accessTokenOverride)'));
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
  assert.match(sql, /alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated/i);
  assert.match(sql, /alter default privileges for role supabase_admin in schema public revoke execute on functions from public, anon, authenticated/i);
  assert.match(sql, /alter default privileges for role postgres revoke execute on functions from public/i);
  assert.match(sql, /alter default privileges for role supabase_admin revoke execute on functions from public/i);
  const preflight=read('supabase/live_preflight_readonly.sql');
  assert.match(preflight, /API default function privilege audit/);
  assert.ok(preflight.includes("acldefault('f',function_owner.oid)"));
});


test('Supabase auth persists sessions and refreshes tokens until explicit logout', () => {
  assert.match(auth, /persistSession:true/);
  assert.match(auth, /autoRefreshToken:true/);
  assert.match(auth, /storage:window\.localStorage/);
  assert.match(auth, /storageKey:'sr-developers-crm-auth'/);
  assert.match(auth, /client\.auth\.signOut\(\)/);
});


test('public API roles cannot truncate or maintain public tables', () => {
  assert.match(publicTableHardening, /revoke truncate, maintain, trigger, references on all tables in schema public from public, anon, authenticated/i);
  assert.match(publicTableHardening, /alter default privileges for role postgres in schema public revoke truncate, maintain, trigger, references on tables from public, anon, authenticated/i);
  assert.match(publicTableHardening, /alter default privileges for role supabase_admin in schema public revoke truncate, maintain, trigger, references on tables from public, anon, authenticated/i);
});


test('active booking uniqueness is enforced by the database and preflight', () => {
  assert.match(app, /const conflict=db\.bookings\.find/);
  assert.match(bookingGuard, /create unique index if not exists crm_records_active_booking_project_unit_uq/i);
  assert.match(bookingGuard, /lower\(btrim\(payload->>'project'\)\)/i);
  assert.match(bookingGuard, /lower\(btrim\(payload->>'unit'\)\)/i);
  assert.match(bookingGuard, /raise exception/i);
  assert.match(livePreflight, /crm_records_active_booking_project_unit_uq/);
  assert.match(livePreflight, /Active booking uniqueness index/);
  assert.match(hardening, /create unique index if not exists crm_records_active_booking_project_unit_uq/i);
  assert.match(hardening, /lower\(btrim\(payload->>'project'\)\)/i);
  assert.match(hardening, /lower\(btrim\(payload->>'unit'\)\)/i);
  assert.doesNotMatch(hardening, /crm_active_plot_booking_unique/i);
});

test('booking conflict key normalizes project and unit case/whitespace', () => {
  const start = app.indexOf('function normalizeBookingKey(value){');
  const end = app.indexOf('}', start);
  assert.ok(start >= 0 && end > start, 'booking key normalizer must exist');
  const source = app.slice(start, end + 1);
  const normalizeBookingKey = vm.runInNewContext(`${source};normalizeBookingKey`);
  assert.equal(normalizeBookingKey('  Hilalpur Township  '), 'hilalpur township');
  assert.equal(normalizeBookingKey('  A-01  '), 'a-01');
  assert.equal(normalizeBookingKey(null), '');
  assert.ok(app.includes('normalizeBookingKey(x.project)===normalizeBookingKey(project)'));
  assert.ok(app.includes('normalizeBookingKey(x.unit)===normalizeBookingKey(unit)'));
});

test('live preflight audits all-table RLS, privileged grants and function exposure', () => {
  assert.match(livePreflight, /Public table RLS coverage/);
  assert.match(livePreflight, /API table privilege audit/);
  assert.match(livePreflight, /API default table privilege audit/);
  assert.match(livePreflight, /pg_default_acl/);
  assert.match(livePreflight, /aclexplode/);
  assert.match(livePreflight, /SECURITY DEFINER anon execution/);
  assert.match(livePreflight, /Notification RPC execution/);
  assert.match(livePreflight, /Migration inventory/);
  assert.match(livePreflight, /crm_active_plot_booking_unique/);
});

test('preflight table ACL audit includes PUBLIC and PostgreSQL 17 MAINTAIN', () => {
  assert.ok(livePreflight.includes("from pg_class c"));
  assert.ok(livePreflight.includes("aclexplode(coalesce(c.relacl,acldefault('r',c.relowner)))"));
  assert.ok(livePreflight.includes("acl.grantee=0 or r.rolname in ('anon','authenticated')"));
  assert.ok(!livePreflight.includes("information_schema.role_table_grants"));
  const grantSql = publicTableHardening.toLowerCase();
  assert.ok(grantSql.includes("on all tables in schema public from public, anon, authenticated"));
  assert.ok(grantSql.includes("alter default privileges for role postgres in schema public revoke truncate, maintain, trigger, references on tables from public, anon, authenticated"));
  assert.ok(grantSql.includes("alter default privileges for role supabase_admin in schema public revoke truncate, maintain, trigger, references on tables from public, anon, authenticated"));
});

test('team leaders and managers insert/update leads within recursive reporting scope', () => {
  assert.ok(hardening.includes('create policy leads_insert_self on public.leads for insert to authenticated'));
  assert.ok(hardening.includes('with check (created_by=auth.uid() and (assigned_to=auth.uid() or public.is_admin() or public.is_in_my_team(assigned_to)))'));
  assert.ok(hardening.includes('create policy leads_update_scope on public.leads for update to authenticated'));
  assert.ok(hardening.includes('with check (public.is_admin() or assigned_to=auth.uid() or public.is_in_my_team(assigned_to))'));
});

test('manager target writes are limited to accessible profiles', () => {
  assert.ok(roles.includes('with check (created_by=auth.uid() and (public.is_admin() or (public.is_manager() and public.can_access_profile(user_id))));'));
});

test('TimelinesAI webhook prefers header auth and constant-time secret comparison', () => {
  assert.match(webhook, /x-webhook-secret/);
  assert.match(webhook, /legacyQuerySecret/);
  assert.match(webhook, /crypto\.subtle\.digest/);
  assert.match(webhook, /diff \|= a\[i\] \^ b\[i\]/);
  assert.match(webhook, /secretMatches = diff === 0/);
});


test('inactive profile logout passes JWT to push revocation before sign-out', () => {
  const start = auth.indexOf('if(error || !data || !data.is_active){');
  const end = auth.indexOf('\n    try {', start);
  assert.ok(start >= 0 && end > start, 'inactive-profile branch must be located');
  const branch = auth.slice(start, end);
  const logoutEvent = branch.indexOf("new CustomEvent('sr-auth-logout'");
  const signOut = branch.indexOf('client.auth.signOut()');
  assert.ok(logoutEvent >= 0 && signOut > logoutEvent, 'logout event must fire before sign-out');
  assert.match(branch, /accessToken:session\?\.access_token/);
  assert.match(branch, /showGate\(false\)/);
  const push = read('push-client.js');
  assert.match(push, /accessTokenOverride/);
  assert.match(push, /detail\?\.accessToken/);
  assert.match(push, /call\("revoke",t,\{\},accessTokenOverride\)/);
  const explicitLogout = auth.slice(auth.indexOf("signOut.addEventListener('click'"));
  assert.match(explicitLogout, /getSession\(\)/);
  assert.match(explicitLogout, /accessToken:data\?\.session\?\.access_token/);
});

test('inactive CRM profiles may revoke own push tokens but cannot register', () => {
  assert.match(registerPush, /if\(profileError\|\|!profile\)return reply\(\{error:"CRM staff profile required"\},403\)/);
  assert.match(registerPush, /if\(action==="register"&&!profile\.is_active\)return reply\(\{error:"Active CRM staff account required"\},403\)/);
  assert.match(registerPush, /eq\("user_id",user\.id\)\.eq\("token",token\)/);
});


test('bulk staff credential reset endpoint is disabled and contains no mutation path', () => {
  assert.match(bulkStaffReset, /Bulk staff reset is permanently disabled/);
  assert.match(bulkStaffReset, /}, 410\);/);
  assert.doesNotMatch(bulkStaffReset, /updateUserById|set_employee_code_sequence|employee_code|temporaryPassword|RESET_ALL_NON_ADMIN_STAFF|SUPABASE_SERVICE_ROLE_KEY/);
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

test('branch-scoped regression workflow is read-only and non-deploying', () => {
  assert.ok(prSourceWorkflow.includes('branches:\n      - security/public-table-privilege-hardening-20261128'));
  assert.ok(prSourceWorkflow.includes('pull_request:\n    branches: [main]'));
  assert.ok(prSourceWorkflow.includes('workflow_dispatch:'));
  assert.ok(prSourceWorkflow.includes('permissions:\n  contents: read'));
  assert.ok(prSourceWorkflow.includes('node --test tests/*.test.js'));
  assert.doesNotMatch(prSourceWorkflow, /supabase functions deploy/);
  assert.doesNotMatch(prSourceWorkflow, /secrets\./);
  assert.doesNotMatch(prSourceWorkflow, /pull_request_target:/);
});


test('public table hardening revokes sequence UPDATE without removing insert-required SELECT or USAGE', () => {
  const sql = read('supabase/public_table_privilege_hardening.sql');
  assert.match(sql, /REVOKE UPDATE ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;/);
  assert.match(sql, /ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE UPDATE ON SEQUENCES FROM PUBLIC, anon, authenticated;/);
  assert.match(sql, /ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE UPDATE ON SEQUENCES FROM PUBLIC, anon, authenticated;/);
  assert.doesNotMatch(sql, /REVOKE (?:SELECT|USAGE) ON ALL SEQUENCES/);
});


test('anonymous API role cannot read/delete/update existing tables or receive future DML', () => {
  const sql = publicTableHardening;
  assert.match(sql, /REVOKE SELECT, DELETE, UPDATE ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon;/i);
  assert.match(sql, /REVOKE INSERT ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon;/i);
  assert.match(sql, /ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM PUBLIC, anon;/i);
  assert.match(sql, /ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM PUBLIC, anon;/i);
  assert.match(sql, /REVOKE INSERT ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon;/i, 'remove anonymous INSERT grants across public tables');
  assert.match(sql, /GRANT INSERT ON TABLE public\.staff_signup_requests TO anon;/i, 'preserve the narrowly scoped signup INSERT grant');
});

 
test('bulk staff reset decommission workflow is manual-only, production-gated and single-function scoped', () => {
  const retireWorkflow = read('.github/workflows/decommission-bulk-staff-reset.yml');
  const triggerBlock = retireWorkflow.split('permissions:')[0];
  assert.ok(triggerBlock.includes('workflow_dispatch:'));
  assert.equal(triggerBlock.includes('push:'), false);
  assert.equal(triggerBlock.includes('pull_request:'), false);
  assert.equal(triggerBlock.includes('schedule:'), false);
  assert.ok(retireWorkflow.includes('environment: production'));
  assert.ok(retireWorkflow.includes('DISABLE_BULK_STAFF_RESET'));
  assert.ok(retireWorkflow.includes('SUPABASE_ACCESS_TOKEN'));
  assert.ok(retireWorkflow.includes('version: 2.63.0'));
  const deployments = retireWorkflow.split('\n').map(line => line.trim()).filter(line => line.startsWith('supabase functions deploy '));
  assert.deepEqual(deployments, ['supabase functions deploy admin-reset-all-staff-logins --project-ref amzqgvyslzvhcilawunc --yes']);
});


test('CRM record updates cannot reassign ownership outside the caller team', () => {
  const start = hardening.indexOf('drop policy if exists crm_records_update_scope on public.crm_records;');
  const end = hardening.indexOf('drop policy if exists crm_records_delete_scope on public.crm_records;', start);
  assert.ok(start >= 0 && end > start, 'CRM record update policy block must exist');
  const policy = hardening.slice(start, end);
  assert.match(policy, /using \(public\.is_admin\(\) or created_by=auth\.uid\(\) or owner_id=auth\.uid\(\) or public\.is_in_my_team\(owner_id\)\)/);
  assert.match(policy, /with check \(public\.is_admin\(\) or owner_id=auth\.uid\(\) or public\.is_in_my_team\(owner_id\)\)/);
  assert.doesNotMatch(policy, /with check \([^;]*created_by=auth\.uid\(\)[^;]*or owner_id=auth\.uid\(\)/);
});

test('non-admin CRM updates cannot rewrite creator attribution', () => {
  assert.match(hardening, /create or replace function public\.crm_records_guard_creator_change\(\)/i);
  assert.match(hardening, /security invoker/i);
  assert.match(hardening, /new\.created_by is distinct from old\.created_by/i);
  assert.match(hardening, /not public\.is_admin\(\)/i);
  assert.match(hardening, /auth\.role\(\) is distinct from 'service_role'/i);
  assert.match(hardening, /revoke all on function public\.crm_records_guard_creator_change\(\) from public, anon, authenticated/i);
  assert.match(hardening, /create trigger crm_records_guard_creator_change\s+before update of created_by on public\.crm_records/i);
});
