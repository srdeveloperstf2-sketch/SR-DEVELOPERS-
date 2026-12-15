# S.R. Developers CRM — Android release checklist

This checklist is for the first Google Play release. Keep the app's upload key private.

## Current verified preparation

- **Signed Android release workflow: PASS**, GitHub Actions run `49490857133`, release branch commit `ccab9559afa7472dd2202552997e4b898ea9e23f`, job `152356906472`. The job completed all steps successfully: CRM JavaScript syntax, 30 regression tests, Firebase package validation, Capacitor Android project creation/sync, API 36 enforcement, keystore/alias validation, signed APK build, signed AAB build, APK/AAB signature verification, same-certificate comparison, checksums, and artifact upload.
- **Signed artifact:** ID `16856216911`, name `SR-Developers-CRM-Android-signed-release`, 6,976,241 bytes; created `2026-12-15T07:47:52Z`, expires `2027-01-14T07:47:51Z`. Artifact ZIP SHA-256: `b423ff76e2c3eb855309654d3dacc0cc36dfc9c36aa602b8f1effd290efdf8b4`.
- **APK file SHA-256:** `41e76ac25f2e261d1f05a5004b441984717657dc6b8b30ed519ce821be25ef8b`.
- **AAB file SHA-256:** `a9f4906a1bce45d0f8f01e3a2c71eb144080b99ab3021e8048239b0cd3dbeb7f`.
- **Signing certificate SHA-256:** `b347cf6f3b4db9e050bc47448a333788f997ac48895a847d9281f07fad5aee6b`. The workflow verified that APK and AAB use the same certificate. This matches the fingerprint supplied by the owner in the project conversation; Play Console upload-key registration must still be confirmed in the account before upload.
- **CRM regression:** 30/30 tests passed, 0 failed. Job logs include expected mocked-environment warnings for local cache quota and realtime listener availability; these are not live-device tests.
- **Firebase:** the workflow validated the Firebase Android JSON and package ID `in.srdevelopers.crm`; this does not prove end-to-end push delivery on a physical device.
- **Important remaining gates:** install and test the APK on a real Android phone; verify login and each role; verify lead archive visibility and cloud sync; test FCM delivery; confirm Play Console app and upload-key status; complete internal testing. No Play Console upload or public release has been performed.
- **Maintenance warnings:** Node/punycode deprecations, Android/Capacitor deprecated API notes, and GitHub Action runtime deprecation warnings did not fail the signed workflow. Track and update dependencies separately with their own CI validation.

Run link: https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/49490857133
Artifact link: https://github.com/srdeveloperstf2-sketch/SR-DEVELOPERS-/actions/runs/49490857133/artifacts/16856216911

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

1. Run the signed workflow manually from Actions → Build signed S.R. Developers Android APK and AAB → Run workflow, and select `release/dual-signed-apk-aab` in the branch selector. The workflow supports `workflow_dispatch`, so a signed validation build can be run while PR #63 remains Draft; do not merge solely to trigger signing.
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


## Play Console — Internal testing handoff

Use this track for the first controlled distribution after a **signed** AAB is available.

1. In Play Console, select the verified app, then open **Test and release → Testing → Internal testing**.
2. Create or select the internal-testing track. Google currently permits up to 100 internal testers per app.
3. On the Testers tab, create/select an email list and add only confirmed tester Google Account or Google Workspace addresses. A CSV upload replaces the addresses in that list; review it before saving.
4. Add a feedback email address or URL that the release owner has verified and monitors. Do not use an unmonitored or invented address.
5. Create the release and upload only the signed AAB produced by the signed workflow. Review Play Console validation messages before saving or rolling out.
6. Share the opt-in link with the selected testers. Each tester must open the link and opt in with an eligible Google account before installing from Google Play. Allow for propagation time after first publication.
7. Record the tested version/build, device model and Android version, test date, outcome, and reproducible issue details. Keep internal-test feedback separate from production-readiness claims.

Official guidance: https://support.google.com/googleplay/android-developer/answer/9845334

## Account-specific production testing gate

Internal testing is not the same as the closed-testing requirement for production access. First verify the developer account type and creation date in Play Console. If it is a **personal** developer account created after 13 November 2023, Google currently requires a closed test with at least 12 testers continuously opted in for at least 14 days before applying for production access. Do not assume this applies until the account details are confirmed.

Official guidance: https://support.google.com/googleplay/android-developer/answer/14151465

## Privacy, Data safety, and reviewer-readiness evidence

Do not complete declarations from assumptions or from the internal-test exemption. Before any public release, have the owner/developer verify the actual release build and document:

- Merged Android manifest permissions and the purpose of each permission.
- Data collected or transmitted by the app and its included SDKs, including Firebase/FCM and any analytics/crash tools actually present.
- Whether data is shared with third parties, and the purpose of each transfer.
- Data handling, security in transit/at rest where applicable, retention, and deletion practices, supported by implementation and provider documentation.
- Whether users can create accounts and, if so, the applicable account/data deletion process and required Play Console disclosures.
- A working reviewer access path and test credentials, if the app requires sign-in. Share credentials only through Play Console's designated access-instructions field, never in source control or public notes.
- Accurate privacy-policy URL, store listing, screenshots, app access instructions, and content declarations, each checked against the actual submitted build.

Internal-testing policy treatment can differ from production requirements. Do not treat an internal-testing exemption from the Data safety section as permission to submit inaccurate or incomplete public-release declarations.
