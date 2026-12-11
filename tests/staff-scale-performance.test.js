import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const cloud = fs.readFileSync('cloud-sync.js', 'utf8');
const migration = fs.readFileSync('supabase/50_staff_performance_indexes.sql', 'utf8');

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
