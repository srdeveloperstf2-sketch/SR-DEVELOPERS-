import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync('crm-refresh.js', 'utf8');

function createHarness() {
  const listeners = new Map();
  const attributes = new Map();
  const connection = { dataset: {}, textContent: '', setAttribute: (key, value) => attributes.set(key, value) };
  const synced = { textContent: '', setAttribute: (key, value) => attributes.set(key, value), removeAttribute: key => attributes.delete(key) };
  const nodes = { crmConnectionStatus: connection, crmLastSynced: synced };
  const data = new Map();
  const window = {
    addEventListener: (type, handler) => listeners.set(type, [...(listeners.get(type) || []), handler]),
    dispatch: (type, event = {}) => (listeners.get(type) || []).forEach(handler => handler(event))
  };
  const navigator = { onLine: true };
  const localStorage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value))
  };
  vm.runInNewContext(source, { window, navigator, localStorage, document: { getElementById: id => nodes[id] }, Date, Intl });
  return { window, navigator, connection, synced, data };
}

test('refresh status reflects online and offline network changes', () => {
  const app = createHarness();
  assert.equal(app.connection.textContent, 'Online');
  assert.equal(app.connection.dataset.state, 'online');
  app.navigator.onLine = false;
  app.window.dispatch('offline');
  assert.equal(app.connection.textContent, 'Offline');
  assert.equal(app.connection.dataset.state, 'offline');
  app.navigator.onLine = true;
  app.window.dispatch('online');
  assert.equal(app.connection.textContent, 'Online');
});

test('last sync is stored per signed-in user and cleared from the header on logout', () => {
  const app = createHarness();
  const syncedAt = '2026-12-13T10:00:00.000Z';
  app.window.dispatch('sr-auth-ready', { detail: { user: { id: 'user-1' } } });
  app.window.dispatch('sr-cloud-refresh-complete', { detail: { syncedAt } });
  assert.match(app.synced.textContent, /^Last synced /);
  assert.equal(app.data.get('srcrm_refresh_ui_checkpoint_v1:user-1'), syncedAt);

  app.window.dispatch('sr-auth-logout');
  assert.equal(app.synced.textContent, 'Last synced —');
  app.window.dispatch('sr-auth-ready', { detail: { user: { id: 'user-1' } } });
  assert.match(app.synced.textContent, /^Last synced /);
});

test('refresh indicator reports completed syncs without reloading the page', () => {
  assert.doesNotMatch(source, /location\.(?:reload|replace)|confirm\(/);
  assert.match(fs.readFileSync('cloud-sync.js', 'utf8'), /sr-cloud-refresh-complete'.*syncedAt/s);
});
