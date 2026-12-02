import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const audit = fs.readFileSync(new URL('../supabase/default_acl_readonly_audit.sql', import.meta.url), 'utf8');
const withoutComments = audit.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').trim();
const statements = withoutComments.split(';').map(s => s.trim()).filter(Boolean);

test('default ACL audit covers global and API schema overrides', () => {
  for (const schema of ['public', 'storage', 'graphql', 'graphql_public']) {
    assert.match(audit, new RegExp(schema));
  }
  assert.match(audit, /pg_default_acl/);
  assert.match(audit, /aclexplode/);
  assert.match(audit, /anon|authenticated/);
});

test('future function ACL defaults are revoked in schemas with live API-role grants', () => {
  const hardening = fs.readFileSync(new URL('../supabase/security_definer_function_privilege_hardening.sql', import.meta.url), 'utf8');
  const scopes = [
    ['postgres', 'public'],
    ['supabase_admin', 'public'],
    ['postgres', 'storage'],
    ['supabase_admin', 'graphql'],
    ['supabase_admin', 'graphql_public'],
  ];
  for (const [creator, schema] of scopes) {
    assert.match(
      hardening,
      new RegExp(`alter default privileges for role ${creator} in schema ${schema} revoke execute on functions from public, anon, authenticated`, 'i'),
      `future function defaults must revoke API execution for ${creator} in ${schema}`,
    );
  }
});

test('default ACL audit is a single read-only SELECT', () => {
  assert.equal(statements.length, 1, 'audit should contain exactly one SQL statement');
  assert.match(statements[0], /^select\b/i);
  assert.doesNotMatch(withoutComments, /\b(?:alter|create|drop|insert|update|delete|grant|revoke|truncate|merge|do)\b/i);
});


test('future global function defaults remove PUBLIC EXECUTE for both function creators', () => {
  const hardening = fs.readFileSync(new URL('../supabase/security_definer_function_privilege_hardening.sql', import.meta.url), 'utf8');
  for (const creator of ['postgres', 'supabase_admin']) {
    assert.match(
      hardening,
      new RegExp(`alter default privileges for role ${creator} revoke execute on functions from public`, 'i'),
      `global default EXECUTE must be revoked for ${creator}`,
    );
  }
});

test('future table defaults remove RLS-bypassing privileges in every live API schema scope', () => {
  const tableHardening = fs.readFileSync(new URL('../supabase/public_table_privilege_hardening.sql', import.meta.url), 'utf8');
  const scopes = [
    ['postgres', 'public'],
    ['supabase_admin', 'public'],
    ['postgres', 'storage'],
    ['supabase_admin', 'graphql'],
    ['supabase_admin', 'graphql_public'],
  ];
  for (const [creator, schema] of scopes) {
    assert.match(
      tableHardening,
      new RegExp(`alter default privileges for role ${creator} in schema ${schema} revoke truncate, maintain, trigger, references on tables from public, anon, authenticated`, 'i'),
      `future table defaults must revoke RLS-bypassing privileges for ${creator} in ${schema}`,
    );
  }
});
