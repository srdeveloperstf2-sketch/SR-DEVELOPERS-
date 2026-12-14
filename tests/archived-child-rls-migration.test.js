import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const migration = fs.readFileSync('supabase/crm_records_archived_child_rls_guard.sql', 'utf8');
const rollback = fs.readFileSync('supabase/rollback/crm_records_archived_child_rls_guard.sql', 'utf8');
const archiveMigration = fs.readFileSync('supabase/deleted_leads_archive_migration.sql', 'utf8');

test('archived-child RLS guard is restrictive and requires an active CRM profile', () => {
  for (const command of ['select', 'insert', 'update', 'delete']) {
    assert.match(migration, new RegExp('crm_records_active_archive_' + command + '_guard[\\s\\S]*?as restrictive for ' + command));
  }
  assert.equal((migration.match(/public\.current_role\(\) is not null/g) || []).length, 5);
  assert.match(migration, /public\.is_admin\(\)[\s\S]*?public\.crm_child_parent_not_archived/);
  assert.match(migration, /record_type <> 'lead'/);
});

test('normal child reads and writes recognize current and legacy parent fields and tombstones', () => {
  for (const field of ['lead', 'lead_id', 'leadId', 'client_id']) {
    assert.ok(migration.includes("p_payload->>'" + field + "'"));
  }
  for (const childType of ['followup', 'visit', 'booking', 'call_log']) {
    assert.ok(migration.includes("'" + childType + "'"));
  }
  assert.match(migration, /public\.crm_record_tombstones/);
  assert.match(migration, /t\.record_type = 'lead'/);
  assert.match(migration, /when p_record_type = 'lead'[\s\S]*?t\.record_id = p_record_id/);
  assert.match(migration, /crm_child_parent_not_archived\(id, record_type, payload\)/);
  assert.match(migration, /security invoker/i);
});

test('lead soft-delete and Admin restore RPC remain the recovery path', () => {
  assert.match(migration, /archive_crm_record\(uuid,text\)/);
  assert.match(archiveMigration, /create or replace function public\.restore_crm_record/);
  assert.match(archiveMigration, /public\.is_admin\(\)/);
  assert.doesNotMatch(migration, /delete\s+from\s+public\.crm_records/i);
  assert.doesNotMatch(migration, /drop\s+function[^;]*restore_crm_record/i);
});

test('rollback removes only the added guard objects and leaves data intact', () => {
  for (const name of [
    'crm_records_active_archive_delete_guard',
    'crm_records_active_archive_update_guard',
    'crm_records_active_archive_insert_guard',
    'crm_records_active_archive_select_guard',
    'crm_child_parent_not_archived'
  ]) assert.ok(rollback.includes(name));
  assert.match(rollback, /drop function if exists public\.crm_child_parent_not_archived\(uuid,text,jsonb\)/);
  assert.doesNotMatch(rollback, /delete\s+from\s+public\./i);
  assert.doesNotMatch(rollback, /truncate\s+table/i);
  assert.doesNotMatch(rollback, /drop\s+table/i);
  assert.doesNotMatch(rollback, /restore_crm_record/i);
});
