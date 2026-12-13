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

test('legacy lead_id links are included in local child cleanup and reminder cancellation', () => {
  const helperStart = cloud.indexOf('function suppressLeadChildren(');
  const helperEnd = cloud.indexOf('const normalize=', helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart, 'shared child-suppression helper must exist');
  const helper = cloud.slice(helperStart, helperEnd);
  assert.match(helper, /item\.lead\|\|item\.lead_id/,
    'legacy lead_id must resolve to the parent lead');
  assert.match(helper, /followups.*visits.*bookings.*callLogs/s,
    'all lead-linked child collections must be filtered');
  assert.match(helper, /sr-cancel-lead-reminders/,
    'follow-up and visit reminders must be cancelled when the parent lead is removed');
});
test('call logs inherit visibility and ownership from their parent lead', () => {
  const ownerStart = cloud.indexOf('function ownerFor(');
  const ownerEnd = cloud.indexOf('const isAdmin=', ownerStart);
  assert.ok(ownerStart >= 0 && ownerEnd > ownerStart, 'ownerFor implementation must exist');
  const owner = cloud.slice(ownerStart, ownerEnd);
  assert.match(owner, /\['followups','visits','bookings','callLogs'\]/,
    'call logs must use the parent-lead ownership path, not default to the current user');
  assert.match(owner, /const leadId=item\.lead\|\|item\.lead_id/,
    'legacy lead_id must resolve ownership for call logs');

  const visibilityStart = cloud.indexOf('const visibleOwner=');
  const visibilityEnd = cloud.indexOf('for(const cached of restricted)', visibilityStart);
  assert.ok(visibilityStart >= 0 && visibilityEnd > visibilityStart, 'visibleOwner filter must exist');
  const visibility = cloud.slice(visibilityStart, visibilityEnd);
  assert.match(visibility, /\['followups','visits','bookings','callLogs'\]/,
    'call logs without an explicit owner must be checked against their parent lead');
});

test('background hydration fails closed for orphan child activity', () => {
  const backgroundStart = cloud.indexOf('const backgroundUpload=async()=>');
  const backgroundEnd = cloud.indexOf("window.dispatchEvent(new CustomEvent('sr-cloud-background-sync'", backgroundStart);
  assert.ok(backgroundStart >= 0 && backgroundEnd > backgroundStart,
    'background upload implementation must exist');
  const background = cloud.slice(backgroundStart, backgroundEnd);
  assert.match(background, /\['followups','visits','bookings','callLogs'\]\.includes\(key\)&&\(!parentLeadId\|\|deletedLeadIds\.has\(String\(parentLeadId\)\)\)/,
    'orphan and tombstoned child rows must never enter background upload');
});

test('incremental refresh resolves legacy call log visibility from parent lead', () => {
  const start = cloud.indexOf('const canSee=');
  const end = cloud.indexOf('// Pull only rows changed', start);
  assert.ok(start >= 0 && end > start, 'incremental refresh visibility function must exist');
  const canSee = cloud.slice(start, end);
  assert.match(canSee, /\['followups','visits','bookings','callLogs'\]/,
    'legacy call logs must inherit the parent lead reporting-line visibility');
  assert.match(canSee, /const leadId=item\.lead\|\|item\.lead_id/,
    'legacy lead_id must be supported during incremental refresh');
});


test('cloud upsert removes duplicate IDs and fails closed on cross-type collisions', () => {
  const start = cloud.indexOf('async function persist(db)');
  const end = cloud.indexOf('const DELETE_QUEUE_KEY=', start);
  assert.ok(start >= 0 && end > start, 'persist implementation must exist');
  const persist = cloud.slice(start, end);
  assert.match(persist, /const uniqueRows=new Map\(\)/,
    'duplicate IDs must be normalized before the upsert');
  assert.match(persist, /previous\.record_type!==row\.record_type/,
    'an ID collision across record types must fail closed');
  assert.match(persist, /upsert\(uploadRows,\{onConflict:'id'\}\)/,
    'only unique rows may be sent to Postgres ON CONFLICT');
  assert.match(persist, /synced:uploadRows\.length/,
    'reported sync count must match the rows actually uploaded');
});
