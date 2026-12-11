import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const auth=fs.readFileSync('auth.js','utf8');
const html=fs.readFileSync('index.html','utf8');

test('transient cloud sync errors do not sign out verified staff',()=>{
  const start=auth.indexOf('} catch(syncError) {');
  const end=auth.indexOf('\n    }',start+10);
  const block=auth.slice(start,end);
  assert.match(block,/showApp\(session\.user,data\)/);
  assert.match(block,/sr-cloud-init-failed/);
  assert.doesNotMatch(block,/showGate\(\)|signOut\(/);
});

test('auth session persistence and refresh remain enabled',()=>{
  assert.match(auth,/persistSession:true/);
  assert.match(auth,/autoRefreshToken:true/);
  assert.match(auth,/storageKey:'sr-developers-crm-auth'/);
});

test('remembered login stores identifier only, never password',()=>{
  assert.match(html,/id="rememberLoginId"/);
  assert.match(auth,/srcrm_remembered_login_id/);
  assert.match(auth,/Never store a\s*\/\/ plaintext password/);
  assert.doesNotMatch(auth,/localStorage\.setItem\([^\n]*(?:password|Password)/);
  assert.match(html,/autocomplete="current-password"/);
});
