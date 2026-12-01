import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const guard = fs.readFileSync('supabase/rls_inactive_staff_access_guard.sql', 'utf8');

test('inactive staff cannot create a lead through direct self-assignment', () => {
  const policy = guard.match(/create policy leads_insert_self[\\s\\S]*?;/i);
  assert.ok(policy, 'inactive-account migration must recreate leads_insert_self');
  assert.match(policy[0], /public\\.current_role\\(\\)\\s+is\\s+not\\s+null/i);
  assert.match(policy[0], /created_by=auth\\.uid\\(\\)/i);
  assert.match(policy[0], /assigned_to=auth\\.uid\\(\\)/i);
  assert.doesNotMatch(guard, /\\b(?:drop|truncate)\\s+table\\b|\\bdelete\\s+from\\b/i);
});
