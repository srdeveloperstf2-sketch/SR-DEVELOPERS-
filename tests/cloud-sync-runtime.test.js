import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync('cloud-sync.js', 'utf8');

function makeHarness() {
  const values = new Map();
  let failCheckpointWrites = false;
  const events = [];
  let tombstoneQueries = 0;
  const liveLead = { id: 'live-lead', record_type: 'lead', owner_id: 'staff-1', created_by: 'staff-1', payload: { name: 'Live customer', assigned: 'Staff One' }, updated_at: new Date().toISOString() };
  const archivedLead = { id: 'archived-lead', record_type: 'lead', owner_id: 'staff-1', created_by: 'staff-1', payload: { name: 'Archived customer', assigned: 'Staff One' }, updated_at: new Date().toISOString() };
  const archivedChild = { id: 'archived-followup', record_type: 'followup', owner_id: 'staff-1', created_by: 'staff-1', payload: { lead: 'archived-lead', notes: 'Do not show' }, updated_at: new Date().toISOString() };

  class Query {
    constructor(table) { this.table = table; this.filters = []; }
    select() { return this; }
    eq(...args) { this.filters.push(['eq', ...args]); return this; }
    gte(...args) { this.filters.push(['gte', ...args]); return this; }
    order() { return this; }
    range() { return this; }
    then(resolve, reject) {
      let data = [];
      if (this.table === 'profiles') data = [{ id: 'staff-1', employee_code: 'SRD0001', full_name: 'Staff One', role: 'admin', is_active: true }];
      if (this.table === 'crm_records' && this.filters.some(x => x[0] === 'gte')) data = [liveLead, archivedLead, archivedChild];
      if (this.table === 'crm_record_tombstones') { tombstoneQueries++; if (tombstoneQueries > 1) data = [{ record_id: 'archived-lead', record_type: 'lead', deleted_at: new Date().toISOString() }]; }
      return Promise.resolve({ data, error: null, count: null }).then(resolve, reject);
    }
  }

  const localStorage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) {
      if (failCheckpointWrites && key.startsWith('srcrm_') && key !== 'srcrm_v11') throw new Error('simulated checkpoint storage failure');
      values.set(key, String(value));
    },
    removeItem(key) { values.delete(key); }
  };
  const window = {
    srDb: {
      leads: [{ id: 'archived-lead', name: 'Stale archived lead', owner_id: 'staff-1', assigned: 'Staff One' }],
      followups: [{ id: 'old-followup', lead: 'archived-lead', owner_id: 'staff-1' }],
      visits: [{ id: 'old-visit', lead: 'archived-lead', owner_id: 'staff-1' }],
      bookings: [{ id: 'old-booking', lead: 'archived-lead', owner_id: 'staff-1' }],
      callLogs: [{ id: 'old-call', lead: 'archived-lead', owner_id: 'staff-1' }]
    },
    addEventListener() {},
    dispatchEvent(event) { events.push(event); },
    srRender() {}
  };
  const client = {
    from(table) { return new Query(table); },
    channel() { return { on() { return this; }, subscribe() { return this; } }; },
    removeChannel() {}
  };
  const context = {
    window, localStorage,
    CustomEvent: class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
    crypto: { randomUUID: () => 'generated-id' },
    console: { warn() {}, error() {}, log() {} },
    setTimeout() { return 1; }, clearTimeout() {},
    Promise, Date, JSON, Map, Set, Object, Array, String, Number, Math, Error
  };
  vm.runInNewContext(source, context, { filename: 'cloud-sync.js' });
  return {
    window, localStorage, events,
    setFailCheckpointWrites(value) { failCheckpointWrites = value; },
    async init() {
      return window.srCloudInit(client, { id: 'staff-1' }, { id: 'staff-1', role: 'admin', full_name: 'Staff One' });
    }
  };
}

test('incremental refresh applies new rows, suppresses archived lead children, and retries safely after checkpoint failure', async () => {
  const h = makeHarness();
  await h.init();

  const tombstoneKey = 'srcrm_tombstone_checkpoint_v1:staff-1';
  const priorTombstoneCheckpoint = h.localStorage.getItem(tombstoneKey);
  assert.ok(priorTombstoneCheckpoint, 'initial tombstone bootstrap checkpoint should be saved after cache persistence');

  h.setFailCheckpointWrites(true);
  await assert.rejects(h.window.srCloudRefresh(), /checkpoint storage failure/);
  assert.equal(h.localStorage.getItem('srcrm_refresh_checkpoint_v1:staff-1'), null, 'failed checkpoint write must not advance refresh watermark');
  assert.equal(h.localStorage.getItem(tombstoneKey), priorTombstoneCheckpoint, 'failed refresh must not advance tombstone watermark');

  h.setFailCheckpointWrites(false);
  const result = await h.window.srCloudRefresh();
  assert.equal(result.updated, 1, 'the live lead should be applied while archived rows remain suppressed');
  assert.deepEqual(Array.from(h.window.srDb.leads, x => x.id), ['live-lead']);
  for (const key of ['followups', 'visits', 'bookings', 'callLogs']) {
    assert.equal(h.window.srDb[key].some(x => x.lead === 'archived-lead'), false, key + ' for archived lead must be suppressed');
  }
  assert.ok(h.localStorage.getItem('srcrm_refresh_checkpoint_v1:staff-1'), 'successful retry should advance refresh watermark');
  assert.ok(h.localStorage.getItem(tombstoneKey), 'successful retry should advance tombstone watermark');
  assert.ok(h.events.some(event => event.type === 'sr-cancel-lead-reminders'), 'archiving should dispatch reminder cancellation');
});

test('incremental refresh removes cached rows when reporting access is revoked', () => {
  const visibilityBlock = source.indexOf('if(!canSee(key,payload)){');
  const quarantineBlock = source.indexOf('newlyRestricted.push({key,item:db[key][existingIndex]});');
  const removalBlock = source.indexOf("db[key]=(db[key]||[]).filter(item=>!restrictedIds.has(key+'|'+item.id));");
  assert.ok(visibilityBlock >= 0 && quarantineBlock > visibilityBlock && removalBlock > quarantineBlock,
    'rows that become inaccessible must be quarantined and removed from active staff cache');
});

test('incremental refresh uses the current server-side role and active profile', () => {
  const refreshStart = source.indexOf('async function refreshFromCloud(){');
  const profileRefresh = source.indexOf('profile={...profile,...latestSelf};', refreshStart);
  const roleDerivation = source.indexOf("const currentRole=String(profile?.role||'')", refreshStart);
  const inactiveGuard = source.indexOf("if(!latestSelf)throw new Error('आपका कर्मचारी प्रोफ़ाइल सक्रिय नहीं है।", refreshStart);
  assert.ok(refreshStart >= 0 && inactiveGuard > refreshStart && profileRefresh > inactiveGuard && roleDerivation > profileRefresh,
    'refresh must reject inactive/missing staff and recalculate permissions from the latest server-side role');
});

test('incremental access refresh normalizes spaced and hyphenated role names', () => {
  const refreshStart = source.indexOf('async function refreshFromCloud(){');
  const roleLine = source.slice(refreshStart, source.indexOf('const refreshedAllowed', refreshStart));
  assert.ok(roleLine.includes("replace(/[\\s-]+/g,'_')"),
    'role normalization must treat whitespace and hyphens as separators');
});
