# Android final-release checklist

The signed release workflow is a manual GitHub Actions workflow. Before dispatching it, confirm the version code in Play Console and provide the next available positive integer as `android_version_code`. The workflow takes the package ID from `capacitor.config.json`, the version name from `package.json`, applies the version code to the generated Android project, and checks the built APK identity before artifact upload.

## Required private GitHub Actions secrets

Add these under **Repository → Settings → Secrets and variables → Actions**. Do not commit or share them in chat.

- `GOOGLE_SERVICES_JSON_BASE64`: Base64-encoded Firebase `google-services.json` for Android package `in.srdevelopers.crm`.
- `ANDROID_KEYSTORE_BASE64`: Base64-encoded company-owned Android upload/release keystore.
- `ANDROID_KEYSTORE_PASSWORD`: keystore password.
- `ANDROID_KEY_ALIAS`: exact alias from the existing company keystore.
- `ANDROID_KEY_PASSWORD`: password for the selected key.

Use the company’s existing Play upload key or the accepted app-signing key process. Do not create a replacement key for an existing Play listing. Keep the keystore and its backup under company control.

## Build and verification evidence required

1. Run **Build signed S.R. Developers Android APK and AAB** manually on the reviewed release candidate branch with `android_version_code` greater than the latest Play Console release.
2. Confirm JavaScript checks and regression tests pass.
3. Confirm Firebase JSON package validation, keystore/alias validation, both Gradle release tasks, APK identity/version checks, APK `apksigner` verification, and AAB `jarsigner` verification all pass.
4. Download the `SR-Developers-CRM-Android-signed-release` artifact and retain its Actions run URL, artifact checksum, and expiry date with the release record.
5. Install the APK on a company test Android phone. Test login/logout, Admin/Manager/Team Leader/Sales Executive visibility, lead create/assign/follow-up/recovery, restart/session persistence, and notifications. Record device model, Android version, build/run, and observed results.
6. Test the AAB through Play Console internal testing only after owner approval. Complete organization and phone verification using accurate company information. Do not submit placeholders or publish to production without owner approval.
