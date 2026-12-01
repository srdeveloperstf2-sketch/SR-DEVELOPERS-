import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const signed = fs.readFileSync('.github/workflows/android-signed-release.yml', 'utf8');
const deploy = fs.readFileSync('.github/workflows/supabase-fcm-deploy.yml', 'utf8');
const deployEventLines = deploy.split(/\r?\n/).map(line => line.trim());

test('signed release workflow uses Node 24-compatible action majors', () => {
  for (const action of [
    'actions/checkout@v5',
    'actions/setup-node@v5',
    'actions/setup-java@v5',
    'actions/upload-artifact@v6',
  ]) assert.ok(signed.includes(action), 'missing action: ' + action);
  for (const action of [
    'actions/checkout@v4',
    'actions/setup-node@v4',
    'actions/setup-java@v4',
    'actions/upload-artifact@v4',
  ]) assert.ok(!signed.includes(action), 'old action still present: ' + action);
});

test('Supabase deploy workflow remains manual-only and uses Node 24-compatible actions', () => {
  assert.ok(deployEventLines.includes('workflow_dispatch:'));
  assert.ok(!deployEventLines.includes('push:'));
  assert.ok(!deployEventLines.includes('pull_request:'));
  assert.ok(deploy.includes('actions/checkout@v5'));
  assert.ok(deploy.includes('actions/setup-node@v5'));
  assert.ok(deploy.includes('package-manager-cache: false'));
  assert.ok(!deploy.includes('actions/checkout@v4'));
  assert.ok(!deploy.includes('actions/setup-node@v4'));
});
