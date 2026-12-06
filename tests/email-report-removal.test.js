import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('scheduled CRM email report workflows are removed', () => {
  const removedPaths = [
    '.github/workflows/crm-email-reports.yml',
    '.github/workflows/deploy-crm-email-function.yml',
  ];
  for (const path of removedPaths) {
    assert.equal(fs.existsSync(path), false, 'outbound email-report workflow must remain removed: ' + path);
  }
});

test('both legacy CRM email Edge Functions are inert 410 tombstones', () => {
  const retiredPaths = [
    '../supabase/functions/send-crm-report/index.ts',
    '../supabase/functions/crm-daily-reports/index.ts',
  ];
  for (const path of retiredPaths) {
    const retired = fs.readFileSync(new URL(path, import.meta.url), 'utf8');
    assert.match(retired, /Deno\.serve/);
    assert.ok(retired.includes('CRM email reports are retired.'));
    assert.ok(retired.includes('}, 410);'));
    assert.doesNotMatch(retired, /createClient|RESEND_API_KEY|api\.resend\.com|CRM_REPORT_CRON_SECRET|SUPABASE_SERVICE_ROLE_KEY|sendEmail|fetch\(/i);
    assert.doesNotMatch(retired, /\.from\(/);
  }
});

test('email decommission deployment is manual-only, production-gated and limited to the two retired functions', () => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/decommission-crm-email-functions.yml', import.meta.url), 'utf8');
  const triggerBlock = workflow.split(/^permissions:/m)[0];
  assert.match(triggerBlock, /^on:\s*$/m);
  assert.match(triggerBlock, /^\s+workflow_dispatch:\s*$/m);
  assert.doesNotMatch(triggerBlock, /^\s+(push|pull_request|schedule):\s*$/m);
  assert.match(workflow, /^\s*environment:\s*production\s*$/m);
  assert.match(workflow, /RETIRE_CRM_EMAIL_FUNCTIONS/);
  assert.match(workflow, /SUPABASE_ACCESS_TOKEN/);
  assert.match(workflow, /version:\s*2\.63\.0/);
  const match = workflow.match(/for fn in ([^\n]+); do/);
  assert.ok(match, 'workflow must use a scoped function deployment list');
  assert.deepEqual(match[1].trim().split(/\s+/), ['crm-daily-reports', 'send-crm-report']);
});

test('email report regression workflow uses Node 24-compatible actions and disables cache', () => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/email-report-removal-regression.yml', import.meta.url), 'utf8');
  assert.ok(workflow.includes('actions/checkout@v5'));
  assert.ok(workflow.includes('actions/setup-node@v5'));
  assert.ok(workflow.includes('package-manager-cache: false'));
});
