# S.R. Developers CRM — Android release checklist

This checklist is for the first Google Play release. Keep the app's upload key private.

## Current verified preparation

- Firebase Android JSON was decoded and checked for package `in.srdevelopers.crm` in the unsigned AAB preflight.
- Capacitor Android project generation and sync passed.
- Android `compileSdkVersion` and `targetSdkVersion` were set to 36 in CI.
- Unsigned AAB compilation and file-existence checks passed.
- CRM JavaScript syntax and regression test workflow passed.
- The unsigned AAB is for build verification only. It is not eligible for Play Console upload.

## Laptop-only: create a new upload key

First confirm in Play Console that this app has never had an AAB/APK uploaded and no upload key is already registered. If an upload was already made, stop and inspect Play App Signing before creating/replacing keys.

Use an installed JDK in PowerShell:

```powershell
keytool -help
keytool -genkeypair -v -keystore "$HOME\srdevelopers-upload-key.jks" -alias srdevelopers-upload -keyalg RSA -keysize 3072 -validity 10000
keytool -export -rfc -keystore "$HOME\srdevelopers-upload-key.jks" -alias srdevelopers-upload -file "$HOME\srdevelopers-upload-certificate.pem"
```

- Store the JKS in a secure location outside the Git repository.
- Keep two encrypted/offline backups.
- Do not commit the JKS, certificate private key, or passwords.
- The certificate is public; the JKS and passwords are secret.

## GitHub Actions repository secrets

Repository Settings → Secrets and variables → Actions → New repository secret.

Set these names exactly (values must be created locally; never paste them into chat):

- `ANDROID_KEYSTORE_BASE64`: Base64 of the JKS bytes.
- `ANDROID_KEYSTORE_PASSWORD`: keystore password.
- `ANDROID_KEY_ALIAS`: `srdevelopers-upload` (if that is the alias created).
- `ANDROID_KEY_PASSWORD`: private-key password.

PowerShell Base64 clipboard command:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\srdevelopers-upload-key.jks")) | Set-Clipboard
```

Paste the clipboard content only into the GitHub secret value field. Do not put it in a source file or chat.

The Firebase secret `GOOGLE_SERVICES_JSON_BASE64` is already present and passed the CI package-name validation; do not overwrite it unless a new Firebase Android app/config is intentionally created.

## Build and inspect

1. Run the signed workflow manually from Actions → Build signed S.R. Developers Android APK and AAB → Run workflow, on the reviewed release branch after the PR is approved/merged as intended.
2. Confirm both APK and AAB build jobs pass.
3. Download `SR-Developers-CRM-Android-signed-release`.
4. Verify APK signature with `apksigner verify --verbose app-release.apk`.
5. Verify AAB signature with `jarsigner -verify -verbose -certs app-release.aab`.
6. Keep the SHA-256 checksum file with the release artifacts.
7. Install the APK on a test phone and check login, role access, lead/follow-up flows, push notifications, offline/reconnect behavior, and app update behavior.
8. Upload only the signed AAB to Play Console Internal testing. Review app signing enrollment, release notes, testers, and Play Console warnings before rollout.

## Stop conditions

- Do not merge or publish if signed build fails, signatures do not verify, package ID differs, or upload-key registration is uncertain.
- Do not share passwords or JKS files in chat, email, WhatsApp, or the repository.
- Do not treat an unsigned AAB as a release candidate.
- Do not claim 300-user capacity without a separate load test.
