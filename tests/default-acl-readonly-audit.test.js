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

test('default ACL audit is a single read-only SELECT', () => {
  assert.equal(statements.length, 1, 'audit should contain exactly one SQL statement');
  assert.match(statements[0], /^select\b/i);
  assert.doesNotMatch(withoutComments, /\b(?:alter|create|drop|insert|update|delete|grant|revoke|truncate|merge|do)\b/i);
});
