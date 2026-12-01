import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('outbound CRM email report sender and deployment workflows are removed', () => {
  const removedPaths = [
    '.github/workflows/crm-email-reports.yml',
    '.github/workflows/deploy-crm-email-function.yml',
    'supabase/functions/send-crm-report/index.ts',
    'supabase/functions/crm-daily-reports/index.ts',
  ];
  for (const path of removedPaths) {
    assert.equal(fs.existsSync(path), false, `outbound email-report component must remain removed: ${path}`);
  }
});

test('email report removal workflow uses Node 24-compatible actions and disables cache', () => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/email-report-removal-regression.yml', import.meta.url), 'utf8');
  assert.ok(workflow.includes('actions/checkout@v5'));
  assert.ok(workflow.includes('actions/setup-node@v5'));
  assert.ok(workflow.includes('package-manager-cache: false'));
});
