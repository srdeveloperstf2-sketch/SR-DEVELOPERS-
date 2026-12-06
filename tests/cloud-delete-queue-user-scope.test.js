import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const cloud = fs.readFileSync('cloud-sync.js', 'utf8');

function makeStorage(initial = {}) {
  const data = new Map(Object.entries(initial).map(([k, v]) => [k, String(v)]));
  return {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, String(value)); },
    removeItem(key) { data.delete(key); },
  };
}

function boot(userId, storage, attempts, failingIds = new Set()) {
  const profile = { id: userId, full_name: userId, role: 'staff', is_active: true };
  const window = { addEventListener() {}, dispatchEvent() {}, srRender: undefined };
  class FakeCustomEvent { constructor(type, options = {}) { this.type = type; this.detail = options.detail; } }
  const client = {
    from(table) {
      let mode = 'read', filters = [];
      const q = {
        select() { mode = 'read'; return q; },
        eq(key, value) { filters.push([key, value]); return q; },
        order() { return q; },
        range() { return Promise.resolve({ data: [], error: null }); },
        delete() { mode = 'delete'; filters = []; return q; },
        upsert() { return Promise.resolve({ error: null }); },
        then(resolve, reject) {
          let result;
          if (mode === 'delete') {
            const id = filters.find(([key]) => key === 'id')?.[1];
            const recordType = filters.find(([key]) => key === 'record_type')?.[1];
            attempts.push({ userId, id, recordType });
            result = { error: failingIds.has(id) ? new Error('simulated delete failure') : null };
          } else result = { data: table === 'profiles' ? [profile] : [], error: null };
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return q;
    },
  };
  vm.runInNewContext(cloud, {
    window, localStorage: storage, CustomEvent: FakeCustomEvent,
    console: { warn() {}, error() {}, info() {}, log() {} },
    setTimeout() {}, crypto: { randomUUID() { return 'test-uuid'; } },
  });
  return window.srCloudInit(client, { id: userId }, profile).then(() => window);
}

test('pending cloud deletes are account-scoped and legacy queue is quarantined without replay', async () => {
  const legacy = [{ key: 'leads', id: 'legacy-delete' }];
  const storage = makeStorage({
    srcrm_pending_cloud_deletes_v1: JSON.stringify(legacy),
  });
  const attempts = [];
  const user1 = await boot('user-1', storage, attempts, new Set(['user1-pending']));
  await assert.rejects(user1.srCloudDelete('leads', 'user1-pending'), /waiting for cloud sync/);
  assert.deepEqual(JSON.parse(storage.getItem('srcrm_pending_cloud_deletes_v2:user-1')), [
    { key: 'leads', id: 'user1-pending', userId: 'user-1' },
  ]);

  await boot('user-2', storage, attempts);
  assert.deepEqual(attempts, [{ userId: 'user-1', id: 'user1-pending', recordType: 'lead' }]);
  assert.deepEqual(JSON.parse(storage.getItem('srcrm_pending_cloud_deletes_v1_quarantine')), legacy);
  assert.equal(storage.getItem('srcrm_pending_cloud_deletes_v1'), null);

  // Switching back to the original account must retry only that account's
  // retained delete, then clear its queue after the simulated success.
  await boot('user-1', storage, attempts);
  assert.deepEqual(attempts, [
    { userId: 'user-1', id: 'user1-pending', recordType: 'lead' },
    { userId: 'user-1', id: 'user1-pending', recordType: 'lead' },
  ]);
  assert.deepEqual(JSON.parse(storage.getItem('srcrm_pending_cloud_deletes_v2:user-1')), []);
});


test('Cloud Delete Queue workflow uses Node 24-compatible actions and disables package cache',()=>{
  const workflow=fs.readFileSync(new URL('../.github/workflows/cloud-delete-queue-user-scope.yml',import.meta.url),'utf8');
  assert.ok(workflow.includes('actions/checkout@v5'));
  assert.ok(workflow.includes('actions/setup-node@v5'));
  assert.ok(workflow.includes('package-manager-cache: false'));
  assert.ok(!workflow.includes('actions/checkout@v4')&&!workflow.includes('actions/setup-node@v4'));
});
