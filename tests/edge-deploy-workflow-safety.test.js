import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = fs.readFileSync(new URL('../.github/workflows/deploy-all-edge-functions.yml', import.meta.url), 'utf8');
const triggerBlock = workflow.split(/^permissions:/m)[0];

test('Edge Function deploy workflow is manual-only (no push or PR trigger)', () => {
  assert.match(triggerBlock, /^on:\s*$/m);
  assert.match(triggerBlock, /^\s+workflow_dispatch:\s*$/m);
  assert.doesNotMatch(triggerBlock, /^\s+push:\s*$/m);
  assert.doesNotMatch(triggerBlock, /^\s+pull_request:\s*$/m);
});

test('manual deployment requires an explicit typed confirmation', () => {
  assert.match(triggerBlock, /inputs:\s*\n\s+confirmation:/);
  assert.match(triggerBlock, /required:\s*true/);
  assert.match(triggerBlock, /type:\s*string/);
  assert.match(workflow, /DEPLOY_CONFIRMATION:\s*\$\{\{\s*inputs\.confirmation\s*\}\}/);
  assert.match(workflow, /DEPLOY_REVIEWED_EDGE_FUNCTIONS/);
});

test('deployment keeps the CLI pinned and credential validation fail-closed', () => {
  assert.match(workflow, /supabase\/setup-cli@v1/);
  assert.match(workflow, /version:\s*2\.63\.0/);
  assert.match(workflow, /SUPABASE_ACCESS_TOKEN:\s*\$\{\{\s*secrets\.SUPABASE_ACCESS_TOKEN\s*\}\}/);
  assert.match(workflow, /supabase login --token "\$SUPABASE_ACCESS_TOKEN"/);
  assert.match(workflow, /supabase functions deploy "\$fn" --project-ref "\$PROJECT_REF" --yes/);
});

test('production environment is attached and deploy allowlist excludes staff reset/status and outbound email', () => {
  assert.match(workflow, /^\s*environment:\s*production\s*$/m);
  const match = workflow.match(/for fn in ([^\n]+); do/);
  assert.ok(match, 'workflow must use a scoped function deployment list');
  const allowlist = match[1].trim().split(/\s+/);
  assert.deepEqual(allowlist, [
    'create-partner-login',
    'create-staff-login',
    'deliver-crm-push',
    'login-with-employee-code',
    'register-push-device',
    'timelinesai-webhook',
  ]);
  for (const blocked of ['admin-reset-staff-password', 'admin-toggle-staff-status', 'admin-reset-all-staff-logins', 'send-crm-report', 'crm-daily-reports']) {
    assert.ok(!allowlist.includes(blocked), `deployment allowlist must exclude ${blocked}`);
  }
});

test('deployment safety regression workflow uses Node 24-compatible action majors', () => {
  const regression = fs.readFileSync(new URL('../.github/workflows/edge-deploy-workflow-safety-regression.yml', import.meta.url), 'utf8');
  assert.match(regression, /actions\/checkout@v5/);
  assert.match(regression, /actions\/setup-node@v5/);
  assert.doesNotMatch(regression, /actions\/checkout@v4/);
  assert.doesNotMatch(regression, /actions\/setup-node@v4/);
});

test('push regression trigger covers both deployment-safety branches', () => {
  const regression = fs.readFileSync(new URL('../.github/workflows/edge-deploy-workflow-safety-regression.yml', import.meta.url), 'utf8');
  const pushBlock = regression.split(/^  pull_request:/m)[0];
  assert.match(pushBlock, /^\s+push:\s*$/m);
  assert.match(pushBlock, /^\s+- fix\/manual-edge-deploy-confirmation-20261130\s*$/m);
  assert.match(pushBlock, /^\s+- fix\/edge-deploy-scope-tests-20261201\s*$/m);
});
