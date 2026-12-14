import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = fs.readFileSync('.github/workflows/android-signed-release.yml', 'utf8');

test('signed release is manual and requires the company-confirmed Play version code', () => {
  assert.match(workflow, /workflow_dispatch:\s*\n\s*inputs:/);
  assert.match(workflow, /play_version_code:[\s\S]*?required: true/);
  assert.match(workflow, /Next unused Google Play version code confirmed by the company owner/);
  assert.doesNotMatch(workflow, /^\s*push:/m);
  assert.match(workflow, /ANDROID_KEYSTORE_BASE64/);
  assert.match(workflow, /GOOGLE_SERVICES_JSON_BASE64/);
});

test('signed release builds, verifies, and uploads both APK and AAB', () => {
  assert.match(workflow, /assembleRelease bundleRelease/);
  assert.match(workflow, /apksigner[^\n]+verify/);
  assert.match(workflow, /jarsigner -verify -verbose -certs/);
  assert.match(workflow, /bundletool-all-1\.18\.3\.jar/);
  assert.match(workflow, /sha256sum --check/);
  assert.match(workflow, /aapt[^\n]+dump badging/);
  assert.match(workflow, /java -jar "\$BUNDLETOOL" dump manifest/);
  assert.match(workflow, /app-release\.apk/);
  assert.match(workflow, /app-release\.aab/);
  assert.match(workflow, /actions\/upload-artifact@v4/);
});

test('release signing secrets are validated without printing their values', () => {
  assert.match(workflow, /ANDROID_KEYSTORE_PASSWORD/);
  assert.match(workflow, /ANDROID_KEY_ALIAS/);
  assert.match(workflow, /ANDROID_KEY_PASSWORD/);
  assert.match(workflow, /if ! keytool -list[\s\S]*?\/dev\/null 2>&1/);
  assert.match(workflow, /Keystore validation failed\. Check keystore password and key alias; credentials are not printed\./);
  assert.doesNotMatch(workflow, /echo\s+\$ANDROID_KEYSTORE_PASSWORD/);
  assert.doesNotMatch(workflow, /echo\s+\$ANDROID_KEY_PASSWORD/);
});
