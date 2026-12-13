# Android final release checklist

This repository builds the S.R. Developers CRM as a Capacitor Android app.

## Required GitHub Actions secrets

Add these under **Repository → Settings → Secrets and variables → Actions**. Never commit them to the repository or paste them into chat.

- `GOOGLE_SERVICES_JSON_BASE64`: Base64-encoded Firebase `google-services.json` for Android package `in.srdevelopers.crm`.
- `ANDROID_KEYSTORE_BASE64`: Base64-encoded company-owned Android upload/release keystore file (.jks or .keystore).
- `ANDROID_KEYSTORE_PASSWORD`: keystore password.
- `ANDROID_KEY_ALIAS`: exact key alias inside the keystore.
- `ANDROID_KEY_PASSWORD`: password for that key.

The keystore must be backed up securely by the company. Do not create a replacement key if this app already has a Play Store upload key; a different key can block updates to an existing Play listing.

## Build process

The workflow runs CRM JavaScript syntax checks and regression tests, packages the web assets, validates the Firebase Android package ID, validates the keystore and alias without printing passwords, then runs:

- `./gradlew assembleRelease` to build a signed APK.
- `./gradlew bundleRelease` to build a signed AAB.

It verifies the APK with Android `apksigner` and the AAB with `jarsigner`, then uploads both as the `SR-Developers-CRM-Android-signed-release` workflow artifact.

## Release gates

1. All required secrets must be present and valid.
2. Workflow tests and both Gradle release tasks must pass.
3. Install the signed APK on a company test Android phone and test login, role access, lead actions, follow-ups, refresh, and notifications.
4. Upload the AAB to Play Console internal testing and complete Google organization/phone verification.
5. Promote to production only after owner approval and successful acceptance testing.

A successful build is not, by itself, proof of Play Store approval or production readiness.
