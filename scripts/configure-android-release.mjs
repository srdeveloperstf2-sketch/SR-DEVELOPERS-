import fs from 'node:fs';
import path from 'node:path';

const expectedAppId = 'in.srdevelopers.crm';
const versionCode = process.env.ANDROID_VERSION_CODE || '';
if (!/^[1-9]\d*$/.test(versionCode)) {
  throw new Error('ANDROID_VERSION_CODE must be a positive integer confirmed against the latest Play Console release.');
}
if (BigInt(versionCode) > 2_100_000_000n) {
  throw new Error('ANDROID_VERSION_CODE exceeds Google Play’s maximum supported version code.');
}

const capacitor = JSON.parse(fs.readFileSync('capacitor.config.json', 'utf8'));
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));
if (capacitor.appId !== expectedAppId) {
  throw new Error(`Capacitor appId must be ${expectedAppId}; received ${capacitor.appId || 'empty'}.`);
}
if (!/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$/.test(packageJson.version || '')) {
  throw new Error('package.json must contain a valid semantic app version.');
}

const gradlePath = path.join('android', 'app', 'build.gradle');
let gradle = fs.readFileSync(gradlePath, 'utf8');
const appIdMatch = gradle.match(/^\s*applicationId\s+["']([^"']+)["']\s*$/m);
if (!appIdMatch || appIdMatch[1] !== expectedAppId) {
  throw new Error(`Generated Android applicationId must be ${expectedAppId}.`);
}

const codeMatches = [...gradle.matchAll(/^(\s*)versionCode\s+\d+\s*$/gm)];
const nameMatches = [...gradle.matchAll(/^(\s*)versionName\s+["'][^"']+["']\s*$/gm)];
if (codeMatches.length !== 1 || nameMatches.length !== 1) {
  throw new Error('Generated Gradle file must contain exactly one default versionCode and versionName.');
}
gradle = gradle.replace(codeMatches[0][0], `${codeMatches[0][1]}versionCode ${versionCode}`);
gradle = gradle.replace(nameMatches[0][0], `${nameMatches[0][1]}versionName "${packageJson.version}"`);
fs.writeFileSync(gradlePath, gradle);

console.log(`Android release identity configured: ${expectedAppId} ${packageJson.version} (${versionCode}).`);
