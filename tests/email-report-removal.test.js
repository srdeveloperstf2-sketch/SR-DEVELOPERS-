import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('outbound CRM email report sender and scheduled workflows are removed', () => {
  const removedPaths = [
    '.github/workflows/crm-email-reports.yml',
    '.github/workflows/deploy-crm-email-function.yml',
    'supabase/functions/send-crm-report/index.ts',
  ];
  for (const path of removedPaths) {
    assert.equal(fs.existsSync(path), false, 'outbound email-report component must remain removed: ' + path);
  }
});

test('legacy crm-daily-reports Edge Function is a non-sending 410 tombstone', () => {
  const retired = fs.readFileSync(new URL('../supabase/functions/crm-daily-reports/index.ts', import.meta.url), 'utf8');
  assert.match(retired, /Deno\.serve/);
  assert.match(retired, /return response\(req, \{ error: "CRM email reports are retired\." \}, 410\);/);
  assert.match(retired, /CRM email reports are retired/);
  assert.doesNotMatch(retired, /createClient|RESEND_API_KEY|api\.resend\.com|CRM_REPORT_CRON_SECRET|SUPABASE_SERVICE_ROLE_KEY|sendEmail|fetch\(/i);
  assert.doesNotMatch(retired, /\.from\(/);
});

test('email report removal workflow uses Node 24-compatible actions and disables cache', () => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/email-report-removal-regression.yml', import.meta.url), 'utf8');
  assert.ok(workflow.includes('actions/checkout@v5'));
  assert.ok(workflow.includes('actions/setup-node@v5'));
  assert.ok(workflow.includes('package-manager-cache: false'));
});
