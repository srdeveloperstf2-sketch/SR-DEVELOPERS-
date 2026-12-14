import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = path => fs.readFileSync(path, 'utf8');
const html = read('index.html');
const css = read('crm-premium.css');
const app = read('app.js');
const badgeSource = read('status-badges.js');
const serviceWorker = read('sw.js');

const modules = {
  dashboard: ['#1d4ed8', '#eff6ff'],
  leads: ['#0f766e', '#f0fdfa'],
  followups: ['#c2410c', '#fff7ed'],
  visits: ['#7e22ce', '#faf5ff'],
  bookings: ['#15803d', '#f0fdf4'],
  inventory: ['#0e7490', '#ecfeff'],
  payments: ['#be185d', '#fdf2f8'],
  partners: ['#9a3412', '#fff7ed'],
  attendance: ['#4338ca', '#eef2ff'],
  team: ['#334155', '#f1f5f9'],
  reports: ['#6d28d9', '#f5f3ff'],
  projects: ['#115e59', '#f0fdfa'],
  sharing: ['#0369a1', '#f0f9ff'],
  tools: ['#475569', '#f8fafc'],
  staffControl: ['#1e3a8a', '#eff6ff'],
};

test('every existing CRM view has a distinct module accent and light tint', () => {
  for (const [id, [accent, tint]] of Object.entries(modules)) {
    assert.match(html, new RegExp('id="' + id + '"[^>]*class="view'));
    assert.ok(css.includes('#' + id + '.view{--module-accent:' + accent + ';--module-tint:' + tint + '}'), id + ' palette missing');
  }
  assert.equal(new Set(Object.values(modules).map(([accent]) => accent)).size, Object.keys(modules).length);
});

test('module heading bands, selected navigation and module buttons use the same accent', () => {
  assert.match(css, /\.view\[id\]>\s*\.panel>h2:first-child[\s\S]*?background:var\(--module-accent\);color:#fff/);
  assert.match(css, /#tabs button\.active\[data-tab="followups"\]\{background:#c2410c\}/);
  assert.match(css, /#tabs button\.active\[data-tab="payments"\]\{background:#be185d\}/);
  assert.match(css, /\.view\[id\] button:not\(\.secondary\):not\(\.danger\):not\(\.portal-text-btn\)\{background:var\(--module-accent\)/);
});

test('status badge maps keep readable text, consistent tones, and escape record content', () => {
  const window = {};
  vm.runInNewContext(badgeSource, { window });
  const badge = window.srStatusBadge;
  assert.match(badge('New'), /status-new/);
  assert.match(badge('Hot'), /status-hot/);
  assert.match(badge('Warm'), /status-warm/);
  assert.match(badge('Cold'), /status-cold/);
  assert.match(badge('Pending'), /status-pending/);
  assert.match(badge('Overdue'), /status-overdue/);
  assert.match(badge('Completed'), /status-success/);
  assert.match(badge('Site Visit Scheduled'), /status-visit/);
  assert.match(badge('Cancelled'), /status-neutral/);
  assert.match(badge('Online'), /status-online/);
  assert.match(badge('Offline'), /status-offline/);
  assert.match(badge('<img src=x onerror=alert(1)>'), /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(badge('<img src=x>'), /<img/);
});

test('lead, follow-up, booking and inventory records render shared status badges', () => {
  assert.match(html, /<script src="status-badges\.js\?v=20261214-1"><\/script>[\s\S]*?<script src="app\.js/);
  assert.match(app, /window\.srStatusBadge\(l\.status\)/);
  assert.match(app, /window\.srStatusBadge\(l\.priority\)/);
  assert.match(app, /window\.srStatusBadge\(x\.calledAt\?'Completed':'Pending'\)/);
  assert.match(app, /window\.srStatusBadge\(x\.status\)/);
  assert.match(app, /window\.srStatusBadge\(p\.status\)/);
  assert.match(html, /crm-premium\.css\?v=20261214-module1/);
  assert.match(html, /app\.js\?v=20261214-status1/);
  assert.match(serviceWorker, /const C=['"]sr-crm-v52['"];/);
  assert.match(serviceWorker, /status-badges\.js\?v=20261214-1/);
  assert.match(serviceWorker, /crm-premium\.css\?v=20261214-module1/);
});

