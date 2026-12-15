# S.R. Developers CRM — Android release checklist

This checklist is for the first Google Play release. Keep the app's upload key private.

## Current verified preparation

- Latest CRM JavaScript syntax and regression workflow: PASS, GitHub Actions run `49455206148` (#17) on release commit `a0cf4e3636f1bee4237e1fef27e056037f2dbea8`; all 30 tests passed (0 failed). Job ID: `152238380328`.
- Latest Android AAB preflight: PASS, run `49455206113` (#16) on the same release commit; Firebase Android JSON/package validation, Capacitor project creation/sync, API 36 enforcement, Gradle `bundleRelease`, AAB existence check, and artifact upload all passed. Job ID: `152238379606`.
- AAB preflight artifact: ID `16838823739`, name `sr-crm-unsigned-aab-preflight`, 3,452,187 bytes; artifact ZIP SHA-256 `4e6c56d948f0ff20cdb280cabc5089d0659f34da4d270b376eb8aef34d56e2ba`; created `2026-12-15T03:29:14Z`, expires `2026-12-18T03:29:13Z` (inspection only; short retention). This digest identifies the uploaded artifact archive, not the AAB's standalone file checksum.
- The AAB job log confirms Gradle ran `:app:signReleaseBundle`; the workflow does not inspect the AAB signer certificate or compare it with the owner's registered upload certificate. Treat the artifact as inspection-only; do not upload it to Play Console.
- The CRM regression log reports 30/30 passing tests, but also prints expected mocked-environment warnings for local cache quota and realtime listener availability. Node emits module-type/punycode deprecation warnings, and GitHub reports Node.js 20 action-runtime deprecation warnings. The AAB build warns that the Android Gradle Plugin should be updated for compileSdk 36. These warnings did not fail the runs; track them separately from release gates.
- These CI results confirm the Firebase configuration was available and validated during that run; they do not guarantee future secret availability or replace owner-side Firebase Console review.
- The AAB from this preflight is inspection-only and is not approved for Play Console upload. Although the workflow is named “unsigned AAB preflight”, the recorded Gradle log includes `:app:signReleaseBundle`; this preflight does not inspect the AAB signing certificate or compare it with the owner's registered upload certificate. Therefore, do not assume the artifact is unsigned or correctly signed. On the owner-controlled signed release, verify the AAB with `jarsigner -verify -verbose -certs` and independently compare its signer certificate SHA-256 with the intended Play upload certificate before any upload.
- GitHub Actions logs emit a Node.js 20 deprecation warning for the current `@v4` actions; it did not fail either run and is a maintenance item, not a release pass/fail gate.


- Latest Actions logs (2026-12-15): CRM release preflight run `49455206148` passed all 30 regression tests (0 failed), job `152238380328`; AAB preflight run `49455206113` completed successfully, job `152238379606`. The AAB log explicitly runs `:app:signReleaseBundle`, so the job name does not establish that the artifact is unsigned. No certificate inspection or Play upload-certificate fingerprint comparison occurs in this preflight. Artifact ZIP digest and ID above are the latest for this run.
- The latest test log also contains Node module-type and `punycode` deprecation warnings; the AAB log contains Java/Capacitor deprecated-API notes and GitHub Node.js 20 action-runtime deprecation notices. They did not fail these runs.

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
