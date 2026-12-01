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
const workflow = fs.readFileSync(new URL('../.github/workflows/pr-source-regression.yml', import.meta.url), 'utf8');

test('package explicitly declares ESM for Node regression tests', () => {
  assert.equal(pkg.type, 'module');
});

test('browser scripts do not use CommonJS require or exports', () => {
  for (const path of browserScripts) {
    const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\\brequire\\s*\\(|\\bmodule\\.exports\\b|\\bexports\\s*\\./, path);
  }
});

test('regression workflow uses Node 24-compatible actions without package cache', () => {
  assert.match(workflow, /actions\\/checkout@v5/);
  assert.match(workflow, /actions\\/setup-node@v5/);
  assert.match(workflow, /package-manager-cache:\\s*false/);
  assert.doesNotMatch(workflow, /actions\\/(?:checkout|setup-node)@v4/);
});
