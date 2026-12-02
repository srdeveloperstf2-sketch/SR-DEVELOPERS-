import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const guard = fs.readFileSync('supabase/rls_inactive_staff_access_guard.sql', 'utf8');
const extended = fs.readFileSync('supabase/rls_inactive_staff_extended_guard.sql', 'utf8');

function policyBlock(source, name) {
  const start = source.toLowerCase().indexOf('create policy ' + name.toLowerCase());
  assert.ok(start >= 0, 'policy must be recreated: ' + name);
  const end = source.indexOf(';', start);
  assert.ok(end > start, 'policy statement must terminate: ' + name);
  return source.slice(start, end + 1);
}

test('inactive staff cannot create a lead through direct self-assignment', () => {
  const policy = policyBlock(guard, 'leads_insert_self');
  assert.match(policy, /public\\.current_role\\(\\)\\s+is\\s+not\\s+null/i);
  assert.match(policy, /created_by=auth\\.uid\\(\\)/i);
  assert.match(policy, /assigned_to=auth\\.uid\\(\\)/i);
  assert.doesNotMatch(guard, /\\b(?:drop|truncate)\\s+table\\b|\\bdelete\\s+from\\b/i);
});

test('inactive staff cannot use direct-self paths in CRM, projects, attendance, targets, messages, or leave', () => {
  const activeRoleGuard = /public\\.current_role\\(\\)\\s+is\\s+not\\s+null|public\\.current_role\\(\\)\\s+in\\s*\\(/i;
  const guardedPolicies = [
    'crm_records_read_scope','crm_records_insert_scope','crm_records_update_scope','crm_records_delete_scope','projects_read',
    'attendance_read_scope','attendance_insert_self','attendance_update_scope',
    'targets_read_scope','targets_insert_scope','targets_update_scope','targets_delete_admin',
    'messages_read','messages_insert',
    'leave_requests_read_scope','leave_requests_insert_self','leave_requests_review_scope'
  ];
  for (const name of guardedPolicies) {
    const block = policyBlock(extended, name);
    if (name === 'targets_delete_admin') assert.match(block, /public\\.is_admin\\(\\)/i);
    else assert.match(block, activeRoleGuard, 'active-role guard missing from ' + name);
  }
});

test('lead, profile, and team access helpers fail closed when current role is null', () => {
  const profileHelper = guard.match(/create or replace function public\\.can_access_profile[\\s\\S]*?\\$\\$;/i);
  const leadHelper = guard.match(/create or replace function public\\.can_access_lead[\\s\\S]*?\\$\\$;/i);
  const teamHelper = guard.match(/create or replace function public\\.is_in_my_team[\\s\\S]*?\\$\\$;/i);
  assert.ok(profileHelper && leadHelper && teamHelper, 'guard migration must recreate all access helpers');
  assert.match(profileHelper[0], /public\\.current_role\\(\\)\\s+is\\s+not\\s+null/i);
  assert.match(leadHelper[0], /public\\.current_role\\(\\)\\s+is\\s+not\\s+null/i);
  assert.match(teamHelper[0], /where\\s+public\\.current_role\\(\\)\\s+in\\s*\\(\\s*'admin'\\s*,\\s*'manager'\\s*,\\s*'team_leader'\\s*\\)/i);
  assert.match(teamHelper[0], /select\\s+public\\.current_role\\(\\)\\s+in\\s*\\(\\s*'admin'\\s*,\\s*'manager'\\s*,\\s*'team_leader'\\s*\\)\\s+and\\s+exists/i);
});

test('Inactive Staff guard workflow uses Node 24-compatible actions and disables package cache',()=> {
  const workflow=fs.readFileSync(new URL('../.github/workflows/inactive-staff-lead-insert-guard.yml',import.meta.url),'utf8');
  assert.ok(workflow.includes('actions/checkout@v5'));
  assert.ok(workflow.includes('actions/setup-node@v5'));
  assert.ok(workflow.includes('package-manager-cache: false'));
  assert.ok(!workflow.includes('actions/checkout@v4')&&!workflow.includes('actions/setup-node@v4'));
});
