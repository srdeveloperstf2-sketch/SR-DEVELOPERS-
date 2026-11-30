import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const browserScripts = [
  '../app.js',
  '../emi.js',
  '../cloud-sync.js',
  '../auth.js',
  '../staff-control.js',
  '../notifications.js',
  '../partner-admin.js',
  '../crm-insights.js',
  '../push-client.js',
  '../partner.js',
  '../sw.js',
];

test('package explicitly declares ESM for Node regression tests', () => {
  assert.equal(pkg.type, 'module');
});

test('browser scripts do not use CommonJS require or exports', () => {
  for (const path of browserScripts) {
    const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\\brequire\\s*\\(|\\bmodule\\.exports\\b|\\bexports\\s*\\./, path);
  }
});
