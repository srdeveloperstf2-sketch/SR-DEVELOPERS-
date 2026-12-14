import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync('app.js', 'utf8');
const window = {};
const start = source.indexOf('window.srCreateSafeBackupSnapshot=function');
const end = source.indexOf('\n};', start) + 3;
assert.ok(start >= 0 && end > start, 'safe backup helper is defined in app.js');
vm.runInNewContext(source.slice(start, end), { window, Set, JSON, Array, String, Error });
const create = window.srCreateSafeBackupSnapshot;

test('general backup removes archived leads, archived child rows, and restricted cache', () => {
  const db = {
    leads: [{ id: 'active' }, { id: 'archived' }],
    followups: [{ id: 'f1', lead: 'active' }, { id: 'f2', lead: 'archived' }],
    visits: [{ id: 'v1', lead_id: 'active' }, { id: 'v2', lead: 'active', lead_id: 'archived' }],
    bookings: [{ id: 'b1', leadId: 'active' }, { id: 'b2' }],
    callLogs: [{ id: 'c1', client_id: 'active' }, { id: 'c2', client_id: 'archived' }],
    _restrictedCache: [{ key: 'leads', item: { id: 'other-team' } }],
    staff: [{ id: 'staff-1' }]
  };
  const backup = create(db, true, ['archived']);
  assert.deepEqual(backup.leads.map(row => row.id), ['active']);
  assert.deepEqual(backup.followups.map(row => row.id), ['f1']);
  assert.deepEqual(backup.visits, [{ id: 'v1', lead_id: 'active' }]);
  assert.deepEqual(backup.bookings, [{ id: 'b1', leadId: 'active' }]);
  assert.deepEqual(backup.callLogs, [{ id: 'c1', client_id: 'active' }]);
  assert.equal(Object.hasOwn(backup, '_restrictedCache'), false);
  assert.deepEqual(backup.staff, db.staff);
  assert.equal(db._restrictedCache.length, 1, 'source data is not mutated');
});

test('backup fails closed until cloud and archive state are verified', () => {
  assert.throws(() => create({ leads: [] }, false, []), /Cloud Sync/);
  assert.throws(() => create({ leads: [] }, true, null), /Archive/);
});

test('general export invokes the filtered backup helper and requires archived-lead state', () => {
  assert.match(source, /srCreateSafeBackupSnapshot\(db,window\.srCloudReady===true,archivedLeadIds\)/);
  assert.match(source, /typeof window\.srGetArchivedLeadIds==='function'/);
});

