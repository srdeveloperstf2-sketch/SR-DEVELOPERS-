import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const migration = fs.readFileSync('supabase/crm_records_archived_child_rls_guard.sql', 'utf8');
const rollback = fs.readFileSync('supabase/rollback/crm_records_archived_child_rls_guard.sql', 'utf8');
const archiveMigration = fs.readFileSync('supabase/deleted_leads_archive_migration.sql', 'utf8');

test('archived-child guard is restrictive, role-gated, and fails closed on changed policies', () => {
  for (const command of ['select', 'insert', 'update', 'delete']) {
    assert.match(migration, new RegExp('crm_records_active_archive_' + command + '_guard[\\s\\S]*?as restrictive for ' + command));
  }
  assert.match(migration, /Expected exactly the reviewed permissive crm_records_read_scope SELECT policy/);
  assert.match(migration, /public\.current_role\(\) is not null/);
  assert.match(migration, /public\.is_admin\(\)/);
});

test('all supported child parent fields are validated and tombstoned parents are hidden', () => {
  for (const field of ['lead', 'lead_id', 'leadId', 'client_id']) assert.ok(migration.includes("p_payload->>'" + field + "'"));
  for (const type of ['followup', 'visit', 'booking', 'call_log']) assert.ok(migration.includes("'" + type + "'"));
  assert.match(migration, /count\(distinct r\.parent_id\)[\s\S]*?=1/);
  assert.match(migration, /crm_record_tombstones/);
  assert.match(migration, /security invoker/i);
});

test('migration aborts for unresolved or malformed references and never deletes child history', () => {
  assert.match(migration, /missing or malformed lead references require owner review/i);
  assert.match(migration, /unresolved lead references; classify them/i);
  assert.match(migration, /record_type <> 'lead'[\s\S]*?crm_child_parent_not_archived/);
  assert.doesNotMatch(migration, /delete\s+from\s+public\.crm_records/i);
  assert.doesNotMatch(migration, /truncate\s+table/i);
});

test('soft-delete and Admin restore functions remain the recovery path', () => {
  assert.match(migration, /archive_crm_record\(uuid,text\)/);
  assert.match(archiveMigration, /create or replace function public\.restore_crm_record/);
  assert.match(archiveMigration, /public\.is_admin\(\)/);
  assert.doesNotMatch(migration, /drop\s+function[^;]*restore_crm_record/i);
});

test('rollback removes only the new guard objects and leaves stored data intact', () => {
  for (const name of ['crm_records_active_archive_delete_guard','crm_records_active_archive_update_guard','crm_records_active_archive_insert_guard','crm_records_active_archive_select_guard','crm_child_parent_not_archived']) assert.ok(rollback.includes(name));
  assert.doesNotMatch(rollback, /delete\s+from\s+public\./i);
  assert.doesNotMatch(rollback, /truncate\s+table/i);
  assert.doesNotMatch(rollback, /drop\s+table/i);
  assert.doesNotMatch(rollback, /restore_crm_record/i);
});

