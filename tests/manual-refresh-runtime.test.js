import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { setTimeout as delay } from 'node:timers/promises';

const source = fs.readFileSync('cloud-sync.js', 'utf8');

function makeHarness({ profiles, db, initialRows = [], rowsForRefresh, tombstonesForRefresh }) {
  const storage = new Map();
  const events = [];
  let refreshCount = 0;
  let tombstoneCount = 0;
  const window = {
    srDb: db,
    addEventListener() {},
    dispatchEvent(event) { events.push(event); },
    srRender() {}
  };

  class Query {
    constructor(table) { this.table = table; this.filters = []; this.bounds = [0, 249]; }
    select() { return this; }
    eq(...args) { this.filters.push(['eq', ...args]); return this; }
    gte(...args) { this.filters.push(['gte', ...args]); return this; }
    order() { return this; }
    range(from, to) { this.bounds = [from, to]; return this; }
    then(resolve, reject) {
      let data = [];
      if (this.table === 'profiles') data = profiles;
      if (this.table === 'crm_records') {
        if (this.filters.some(filter => filter[0] === 'gte')) {
          const call = refreshCount++;
          data = rowsForRefresh(call, window) || [];
          const since = this.filters.find(filter => filter[0] === 'gte')?.[2];
          if (since) data = data.filter(row => Date.parse(row.updated_at) >= Date.parse(since));
        } else data = initialRows;
      }
      if (this.table === 'crm_record_tombstones') {
        const call = tombstoneCount++;
        data = tombstonesForRefresh(call, window) || [];
      }
      const [from, to] = this.bounds;
      const result = {
        data: data.slice(from, to + 1).map(row => ({ ...row, payload: row.payload ? { ...row.payload } : row.payload })),
        error: null,
        count: null
      };
      return Promise.resolve(result).then(resolve, reject);
    }
  }

  const client = {
    from(table) { return new Query(table); },
    channel() { return { on() { return this; }, subscribe() { return this; } }; },
    removeChannel() {}
  };
  const localStorage = {
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, value) { storage.set(key, String(value)); },
    removeItem(key) { storage.delete(key); }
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
    async init(user, profile) { return window.srCloudInit(client, user, profile); }
  };
}

test('refresh applies current team visibility and tombstones while preserving a local edit in flight', async () => {
  const profiles = [
    { id: 'manager-1', full_name: 'Manager One', role: 'manager', is_active: true },
    { id: 'leader-1', full_name: 'Leader One', role: 'team_leader', manager_id: 'manager-1', is_active: true },
    { id: 'staff-1', full_name: 'Staff One', role: 'sales_executive', team_leader_id: 'leader-1', is_active: true },
    { id: 'other-1', full_name: 'Other Staff', role: 'sales_executive', is_active: true }
  ];
  const db = {
    leads: [
      { id: 'local-edit', name: 'Local value', notes: 'before refresh', assigned: 'Manager One', owner_id: 'manager-1' },
      { id: 'archived-lead', name: 'Stale archived lead', assigned: 'Manager One', owner_id: 'manager-1' }
    ],
    followups: [{ id: 'legacy-child', lead_id: 'archived-lead', owner_id: 'manager-1' }],
    visits: [], bookings: [],
    callLogs: [{ id: 'archived-call', lead: 'archived-lead', owner_id: 'manager-1' }]
  };
  const rows = [
    { id: 'local-edit', record_type: 'lead', owner_id: 'manager-1', created_by: 'manager-1', payload: { name: 'Remote old value', notes: 'before refresh', assigned: 'Manager One' }, updated_at: new Date().toISOString() },
    { id: 'visible-lead', record_type: 'lead', owner_id: 'leader-1', created_by: 'staff-1', payload: { name: 'Visible', assigned: 'Leader One' }, updated_at: new Date().toISOString() },
    { id: 'hidden-lead', record_type: 'lead', owner_id: 'other-1', created_by: 'other-1', payload: { name: 'Hidden', assigned: 'Other Staff' }, updated_at: new Date().toISOString() },
    { id: 'archived-lead', record_type: 'lead', owner_id: 'manager-1', created_by: 'manager-1', payload: { name: 'Archived', assigned: 'Manager One' }, updated_at: new Date().toISOString() },
    { id: 'archived-child', record_type: 'followup', owner_id: 'manager-1', created_by: 'manager-1', payload: { lead_id: 'archived-lead', notes: 'must stay hidden' }, updated_at: new Date().toISOString() }
  ];
  const h = makeHarness({
    profiles, db,
    rowsForRefresh(call, win) {
      if (call === 0) win.srDb.leads.find(item => item.id === 'local-edit').notes = 'typed while refresh was running';
      return rows;
    },
    tombstonesForRefresh(call) {
      return call === 1 ? [{ record_id: 'archived-lead', record_type: 'lead' }] : [];
    }
  });

  await h.init({ id: 'manager-1' }, { id: 'manager-1', full_name: 'Manager One', role: 'manager', is_active: true });
  const beforeRefresh = new Date().toISOString();
  for (const row of rows) row.updated_at = beforeRefresh;
  await delay(20);
  await h.window.srCloudRefresh();

  assert.equal(db.leads.find(item => item.id === 'local-edit').name, 'Local value');
  assert.equal(db.leads.find(item => item.id === 'local-edit').notes, 'typed while refresh was running');
  assert.ok(db.leads.some(item => item.id === 'visible-lead'));
  assert.ok(!db.leads.some(item => item.id === 'hidden-lead'));
  assert.ok(!db.leads.some(item => item.id === 'archived-lead'));
  assert.ok(!db.followups.some(item => item.lead_id === 'archived-lead'));
  assert.ok(!db.callLogs.some(item => item.lead === 'archived-lead'));
  assert.ok(Date.parse(h.localStorage.getItem('srcrm_refresh_checkpoint_v1:manager-1')) < Date.parse(beforeRefresh));
  assert.ok(h.events.some(event => event.type === 'sr-cloud-refresh-complete'));
});

test('a server edit arriving after the refresh query is picked up on the next pass', async () => {
  const profiles = [{ id: 'staff-1', full_name: 'Staff One', role: 'admin', is_active: true }];
  const db = { leads: [], followups: [], visits: [], bookings: [], callLogs: [] };
  let lateRows = [];
  const lateRow = {
    id: 'arrived-during-refresh', record_type: 'lead', owner_id: 'staff-1', created_by: 'staff-1',
    payload: { name: 'Arrived while refreshing' }, updated_at: new Date(Date.now() + 1_000).toISOString()
  };
  const h = makeHarness({
    profiles, db,
    rowsForRefresh() { return lateRows; },
    tombstonesForRefresh(call) {
      if (call === 1) lateRows = [lateRow];
      return [];
    }
  });

  await h.init({ id: 'staff-1' }, { id: 'staff-1', full_name: 'Staff One', role: 'admin', is_active: true });
  await h.window.srCloudRefresh();
  assert.ok(!db.leads.some(item => item.id === lateRow.id));
  await h.window.srCloudRefresh();

  assert.ok(db.leads.some(item => item.id === lateRow.id));
});
