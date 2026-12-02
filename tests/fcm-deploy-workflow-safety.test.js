import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = fs.readFileSync(new URL('../.github/workflows/supabase-fcm-deploy.yml', import.meta.url), 'utf8');
const triggerBlock = workflow.split(/^permissions:/m)[0];

test('FCM deployment remains manual-only', () => {
  assert.match(triggerBlock, /^on:\s*\n\s+workflow_dispatch:/m);
  assert.doesNotMatch(triggerBlock, /^\s+(?:push|pull_request|schedule):/m);
});

test('manual FCM deployment requires typed confirmation before credentials or deploy', () => {
  assert.match(triggerBlock, /inputs:\s*\n\s+confirmation:/);
  assert.match(triggerBlock, /required:\s*true/);
  assert.match(triggerBlock, /type:\s*string/);
  assert.match(workflow, /DEPLOY_CONFIRMATION:\s*\$\{\{\s*inputs\.confirmation\s*\}\}/);
  assert.match(workflow, /DEPLOY_REVIEWED_FCM_FUNCTIONS/);
  const confirmation = workflow.indexOf('Require explicit manual deployment confirmation');
  const credential = workflow.indexOf('Check deployment credential is present');
  const login = workflow.indexOf('supabase login --token');
  const deploy = workflow.indexOf('supabase functions deploy register-push-device');
  assert.ok(confirmation >= 0 && credential > confirmation && login > credential && deploy > login);
});

test('FCM workflow uses pinned CLI and deploys only the reviewed functions', () => {
  assert.match(workflow, /supabase\/setup-cli@v1/);
  assert.match(workflow, /version:\s*2\.63\.0/);
  assert.doesNotMatch(workflow, /supabase@latest/);
  assert.match(workflow, /supabase functions deploy register-push-device --project-ref amzqgvyslzvhcilawunc/);
  assert.match(workflow, /supabase functions deploy deliver-crm-push --project-ref amzqgvyslzvhcilawunc/);
  assert.match(workflow, /environment:\s*production/);
  assert.match(workflow, /permissions:\s*\n\s+contents:\s*read/);
});


test('FCM deploy and regression workflows use Node 24-compatible actions', () => {
  assert.ok(workflow.includes('actions/checkout@v5'));
  assert.ok(workflow.includes('actions/setup-node@v5'));
  assert.ok(!workflow.includes('actions/checkout@v4'));
  assert.ok(!workflow.includes('actions/setup-node@v4'));
  assert.ok(workflow.includes('package-manager-cache: false'));
  const regression = fs.readFileSync(new URL('../.github/workflows/fcm-deploy-safety-regression.yml', import.meta.url), 'utf8');
  assert.ok(regression.includes('actions/checkout@v5'));
  assert.ok(regression.includes('actions/setup-node@v5'));
  assert.ok(!regression.includes('actions/checkout@v4'));
  assert.ok(!regression.includes('actions/setup-node@v4'));
  assert.ok(regression.includes('package-manager-cache: false'));
});
