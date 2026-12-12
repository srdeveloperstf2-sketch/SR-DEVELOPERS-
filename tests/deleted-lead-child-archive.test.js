import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const cloud = fs.readFileSync('cloud-sync.js', 'utf8');

test('deleted lead child activities are archived, never physically deleted', () => {
  const start = cloud.indexOf('async function flushDeletes()');
  const end = cloud.indexOf('async function deleteRecord(', start);
  assert.ok(start >= 0 && end > start, 'flushDeletes implementation must exist');
  const flush = cloud.slice(start, end);

  // Follow-ups, visits, bookings and call logs must retain their payload in
  // the Admin archive before active CRM rows are removed.
  assert.match(flush, /const archiveKeys=\['leads','followups','visits','bookings','callLogs'\]/);
  assert.match(flush, /const shouldArchive=archiveKeys\.includes\(item\.key\)/);
  assert.match(flush, /client\.rpc\('archive_crm_record'/);
  assert.match(flush, /deleteNonLeadRecord\(item,type\)/);
  assert.doesNotMatch(
    flush,
    /from\(['"]crm_records['"]\)\.delete\(\)/,
    'archived record types must not bypass the archive RPC'
  );
});
