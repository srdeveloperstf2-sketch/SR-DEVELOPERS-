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
