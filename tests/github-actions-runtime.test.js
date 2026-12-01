const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const signed = fs.readFileSync('.github/workflows/android-signed-release.yml', 'utf8');
const deploy = fs.readFileSync('.github/workflows/supabase-fcm-deploy.yml', 'utf8');

test('signed release workflow uses Node 24-compatible action majors', () => {
  assert.match(signed, /actions\/checkout@v5/);
  assert.match(signed, /actions\/setup-node@v5/);
  assert.match(signed, /actions\/setup-java@v5/);
  assert.match(signed, /actions\/upload-artifact@v6/);
  assert.doesNotMatch(signed, /actions\/(?:checkout|setup-node|setup-java|upload-artifact)@v4/);
});

test('Supabase deploy workflow remains manual-only and uses Node 24-compatible actions', () => {
  assert.match(deploy, /workflow_dispatch/);
  assert.doesNotMatch(deploy, /^\s*(?:push|pull_request):/m);
  assert.match(deploy, /actions\/checkout@v5/);
  assert.match(deploy, /actions\/setup-node@v5/);
  assert.match(deploy, /package-manager-cache:\s*false/);
  assert.doesNotMatch(deploy, /actions\/(?:checkout|setup-node)@v4/);
});
