import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const forward=fs.readFileSync('supabase/public_api_non_dml_privilege_hardening.sql','utf8');
const rollback=fs.readFileSync('supabase/rollback/restore_public_api_non_dml_privileges.sql','utf8');

test('review-only privilege migration guards the exact live catalog snapshot',()=>{
  assert.match(forward,/if current_user <> 'postgres'/);
  assert.match(forward,/v_relation_count <> 18 or v_acl_entry_count <> 144/);
  assert.match(forward,/v_default_count <> 16/);
  assert.match(forward,/v_actual_names is distinct from v_expected_names/);
  assert.match(forward,/grantor <> c\.relowner or c\.relowner <> 'postgres'::regrole or e\.is_grantable/);
  assert.match(forward,/grantor <> d\.defaclrole/);
});

test('forward migration changes only four non-DML privileges for public API table ACLs',()=>{
  assert.match(forward,/revoke truncate, maintain, trigger, references\s+on all tables in schema public from anon, authenticated/i);
  assert.match(forward,/alter default privileges for role postgres in schema public\s+revoke truncate, maintain, trigger, references on tables from anon, authenticated/i);
  assert.match(forward,/alter default privileges for role supabase_admin in schema public\s+revoke truncate, maintain, trigger, references on tables from anon, authenticated/i);
  assert.doesNotMatch(forward,/enable row level security|create policy|drop policy|\b(delete|truncate)\s+from\b|revoke\s+(select|insert|update|delete)\b/i);
  assert.match(forward,/v_remaining_relation_grants <> 0 or v_remaining_default_grants <> 0/);
});

test('rollback restores the reviewed explicit object grants and owner defaults behind a drift guard',()=>{
  assert.match(rollback,/v_relation_count <> 18 or v_existing_relation_grants <> 0 or v_existing_default_grants <> 0/);
  assert.match(rollback,/grant truncate, maintain, trigger, references on table/i);
  assert.match(rollback,/public\.employee_activity_summary/);
  assert.match(rollback,/alter default privileges for role postgres in schema public\s+grant truncate, maintain, trigger, references on tables to anon, authenticated/i);
  assert.match(rollback,/alter default privileges for role supabase_admin in schema public\s+grant truncate, maintain, trigger, references on tables to anon, authenticated/i);
  assert.match(rollback,/rollback restores the risky grants/i);
});

