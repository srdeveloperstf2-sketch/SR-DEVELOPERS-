import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('employee-code login fails closed when the server-side rate-limit RPC is unavailable', () => {
  const source = read('supabase/functions/login-with-employee-code/index.ts');
  const rateRpc = source.indexOf('consume_employee_login_attempt');
  const rateError = source.indexOf('if (rateError)', rateRpc);
  const unavailable = source.indexOf('return reply(req, { error: "Login सेवा अस्थायी रूप से उपलब्ध नहीं है।" }, 503);', rateError);
  const profileLookup = source.indexOf('const { data: profile, error: profileError }', rateError);

  assert.ok(rateRpc >= 0, 'login must call the server-side rate limiter');
  assert.ok(rateError > rateRpc, 'login must inspect rate-limit RPC errors');
  assert.ok(unavailable > rateError, 'login must return 503 when rate limiting is unavailable');
  assert.ok(profileLookup > unavailable, 'login must stop before profile lookup when rate limiting fails');
});

test('employee-code login rejects inactive profiles before Supabase Auth password verification', () => {
  const source = read('supabase/functions/login-with-employee-code/index.ts');
  const profileLookup = source.indexOf('const { data: profile, error: profileError }');
  const inactiveGuard = source.indexOf('if (profileError || !profile?.id || profile.is_active !== true)', profileLookup);
  const authUserLookup = source.indexOf('admin.auth.admin.getUserById(profile.id)', profileLookup);
  const passwordSignIn = source.indexOf('publicClient.auth.signInWithPassword', profileLookup);

  assert.match(source, /select\("id,is_active"\)/);
  assert.ok(profileLookup >= 0, 'login must look up the CRM profile');
  assert.ok(inactiveGuard > profileLookup, 'login must reject missing or inactive profiles');
  assert.ok(authUserLookup > inactiveGuard, 'inactive profiles must be rejected before Auth user lookup');
  assert.ok(passwordSignIn > authUserLookup, 'password verification must happen only after active-profile validation');
});

test('staff login creation requires a valid caller and active Admin before creating an Auth user', () => {
  const source = read('supabase/functions/create-staff-login/index.ts');
  const callerAuth = source.indexOf('caller.auth.getUser(token)');
  const adminProfileLookup = source.indexOf('.from("profiles").select("role,is_active")', callerAuth);
  const activeAdminGuard = source.indexOf('if (!profile || profile.role !== "admin" || profile.is_active !== true)', adminProfileLookup);
  const createAuthUser = source.indexOf('admin.auth.admin.createUser(', activeAdminGuard);

  assert.ok(callerAuth >= 0, 'staff creation must validate the caller bearer token');
  assert.ok(adminProfileLookup > callerAuth, 'caller identity must be resolved before checking the CRM role');
  assert.ok(activeAdminGuard > adminProfileLookup, 'caller must have an active Admin profile');
  assert.ok(createAuthUser > activeAdminGuard, 'Auth user creation must occur only after active Admin authorization');
});

test('staff login creation requires an active valid supervisor before inserting a staff profile', () => {
  const source = read('supabase/functions/create-staff-login/index.ts');
  const managerLookup = source.indexOf('.from("profiles").select("id,role,is_active,manager_id")');
  const supervisorGuard = source.indexOf('if (!manager || !validSupervisor || manager.is_active !== true)', managerLookup);
  const profileInsert = source.indexOf('.from("profiles").insert({', managerLookup);

  assert.ok(managerLookup >= 0, 'manager or team-leader assignment must be validated');
  assert.ok(supervisorGuard > managerLookup, 'supervisor must be active and have a valid reporting role');
  assert.ok(profileInsert > supervisorGuard, 'staff profile insertion must follow supervisor validation');
});
