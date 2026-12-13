import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const cloud = fs.readFileSync('cloud-sync.js', 'utf8');
const migration = fs.readFileSync('supabase/50_staff_performance_indexes.sql', 'utf8');
const archive = fs.readFileSync('supabase/deleted_leads_archive_migration.sql', 'utf8');
const disableRestore = fs.readFileSync('supabase/51_disable_archived_lead_restore.sql', 'utf8');

test('login-critical CRM hydration is capped at 50 rows', () => {
  assert.match(cloud, /\.range\(0,49\)/);
  assert.match(cloud, /const pageSize=50;/);
  assert.match(cloud, /Background cloud data load failed/);
});

test('large CRM history continues after login in paginated background batches', () => {
  assert.match(cloud, /if\(hasMorePages\)\{/);
  assert.match(cloud, /\.range\(from,from\+pageSize-1\)/);
  assert.match(cloud, /window\.dispatchEvent\(new CustomEvent\('sr-cloud-progress'/);
});

test('staff-scale indexes are additive and do not weaken RLS', () => {
  assert.match(migration, /crm_record_tombstones_type_record_idx/);
  assert.match(migration, /profiles_active_manager_lookup_idx/);
  assert.match(migration, /profiles_active_team_leader_lookup_idx/);
  assert.doesNotMatch(migration, /drop policy|disable row level security|grant .* to anon/i);
});

test('background hydration rebuilds ID indexes after cache visibility filtering', () => {
  const filterAt = cloud.indexOf('db[key]=keep;');
  const rebuildAt = cloud.indexOf('dbIndex[key]=new Map((db[key]||[]).map((item,index)=>[item.id,index]));');
  const saveAt = cloud.indexOf('const initCacheSaved=safeCacheSave(db);');
  assert.ok(filterAt >= 0 && rebuildAt > filterAt && saveAt > rebuildAt,
    'ID indexes must be rebuilt after visibility filtering and before cache save/background pagination');
});

test('archived lead tombstones suppress stale rows in background hydration', () => {
  assert.ok(cloud.includes('if(isLeadChild&&!parentLeadId)continue;'), 'background upload must reject child rows without a parent lead');
  assert.ok(cloud.includes('if(isLeadChild&&deletedLeadIds.has(String(parentLeadId)))continue;'), 'background upload must reject child rows whose parent is tombstoned');
  assert.match(cloud, /\['followups','visits','bookings','callLogs'\]\.includes\(key\)&&\(!parentLeadId\|\|deletedLeadIds\.has\(String\(parentLeadId\)\)\)\)continue/);
  assert.match(cloud, /function suppressLeadChildren\(db,leadId\)/);
  assert.match(cloud, /sr-cancel-lead-reminders/);
});

test('refresh checkpoint is per-user and advances only after cache persistence', () => {
  assert.match(cloud, /srcrm_refresh_checkpoint_v1:/);
  assert.match(cloud, /if\(!safeCacheSave\(db\)\)throw new Error/);
  assert.ok(cloud.indexOf('safeCacheSave(db))throw new Error') < cloud.indexOf('localStorage.setItem(refreshCheckpointKey,refreshStartedAt)'));
  assert.match(cloud, /getTime\(\)-60000/);
});

test('archiving a lead cancels its native and browser reminder timers', () => {
  const app = fs.readFileSync('app.js', 'utf8');
  assert.match(cloud, /followupIds=.*map\(item=>item\.id\)/);
  assert.match(cloud, /visitIds=.*map\(item=>item\.id\)/);
  assert.match(cloud, /sr-cancel-lead-reminders/);
  assert.match(app, /addEventListener\('sr-cancel-lead-reminders'/);
  assert.match(app, /cancelReminder\('followup',id\)/);
  assert.match(app, /cancelReminder\('visit',id\)/);
  assert.match(app, /browserReminderTimers\.get\(timerKey\)/);
  assert.match(app, /browserReminderTimers\.set\(timerKey,timer\)/);
});

test('tombstones use one full bootstrap then an indexed incremental checkpoint', () => {
  assert.match(cloud, /srcrm_tombstone_checkpoint_v1:/);
  assert.match(cloud, /tombstoneScanStartedAt/);
  assert.match(cloud, /tombstoneQuery\.gte\('deleted_at',tombstoneSince\)/);
  assert.match(cloud, /\.gte\('deleted_at',tombstoneSince\).*\.order\('deleted_at'/);
  assert.match(cloud, /localStorage\.setItem\(tombstoneCheckpointKey,refreshStartedAt\)/);
  assert.match(cloud, /initCacheSaved\)\{try\{localStorage\.setItem\(tombstoneCheckpointKey,tombstoneScanStartedAt\)/);
  assert.match(migration, /crm_record_tombstones_type_deleted_record_idx/);
  assert.match(migration, /\(record_type, deleted_at, record_id\)/);
});

test('signed Android release workflow produces and verifies APK plus Play Store AAB', () => {
  const release = fs.readFileSync('.github/workflows/android-signed-release.yml', 'utf8');
  assert.match(release, /assembleRelease bundleRelease/);
  assert.match(release, /app-release\.aab/);
  assert.match(release, /jarsigner -verify/);
  assert.match(release, /app-release\.apk/);
  assert.match(release, /actions\/upload-artifact@v4/);
});

test('archived leads are export-only and cannot be restored from Cloud Sync', () => {
  assert.match(cloud, /window\.srCloudListArchivedLeads=listArchivedLeads/);
  assert.doesNotMatch(cloud, /restoreArchivedLead|srCloudRestoreArchivedLead|restore_crm_record/);
});

test('child ownership and visibility resolve both lead and lead_id relationships', () => {
  assert.equal((cloud.match(/const leadId=item\.lead\|\|item\.lead_id/g) || []).length, 3);
});


test('authenticated Cloud Sync has SELECT access to every tombstone checkpoint column', () => {
  const archive = fs.readFileSync('supabase/deleted_leads_archive_migration.sql', 'utf8');
  const existingInstall = fs.readFileSync('supabase/51_disable_archived_lead_restore.sql', 'utf8');
  const grant = /grant select \(record_id, record_type, deleted_at\) on public\.crm_record_tombstones to authenticated/i;
  assert.match(archive, grant);
  assert.match(existingInstall, grant);
});

test('archive migration uses valid PostgreSQL dollar-quote delimiters', () => {
  const sql = fs.readFileSync('supabase/deleted_leads_archive_migration.sql', 'utf8');
  assert.match(sql, /do \$\$[\s\S]*?end;\s*\$\$;/i);
  assert.match(sql, /create or replace function public\.archive_crm_record[\s\S]*?end;\s*\$\$;/i);
  assert.doesNotMatch(sql, /do \$\s*\n|end;\s*\n\$;/i);
});

test('foreign-key index migration contains 24 additive indexes in one transaction', () => {
  const fkIndexes = fs.readFileSync('supabase/52_add_fk_indexes.sql', 'utf8');
  assert.match(fkIndexes, /\bbegin;/i);
  assert.match(fkIndexes, /commit;\s*$/i);
  assert.equal((fkIndexes.match(/create index if not exists/g) || []).length, 24);
  assert.doesNotMatch(fkIndexes, /drop index|drop policy|disable row level security/i);
});
