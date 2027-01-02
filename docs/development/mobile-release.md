# Mobile release

Before every submission, check Apple's SDK minimums, Google Play's target API level, and Apple's screenshot specifications against the pinned Expo SDK.

`mobile/toolchain.json` is the version policy: the iOS and Android runner images, Expo SDK, Android target API, EAS CLI and Fastlane. A test fails when a workflow, the Gemfile, `mobile/package.json` or this guide pins another version, and both PR validation and delivery refuse an Android bundle built for another target API. PR validation also runs `expo install --check` and delivery's archive checks on its own builds. Those builds cover one architecture, so a failure only on another first shows in delivery.

## One-time store setup

1. Enrol in the Apple Developer Program and Google Play Console; complete Apple's agreements, tax, banking, trader-status, and contact records and Google's developer verification.
2. Register iOS app `gg.praetorium` in Certificates, Identifiers & Profiles and App Store Connect, with Associated Domains enabled.
3. Create Sign in with Apple Services ID `gg.praetorium.web` with domain `praetorium.gg` and return URL `https://praetorium.gg/api/auth/callback/apple`, grouped with the primary App ID.
4. Create a Sign in with Apple key; set `APPLE_CLIENT_ID=gg.praetorium.web`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, and `APPLE_PRIVATE_KEY` in production. Back up the `.p8` outside the repository.
5. Register `https://praetorium.gg/api/apple-notifications` as the App ID's server-to-server notification endpoint. Register the sending domain and address of PostHog's transactional email sender with Apple's private email relay.
6. Create Android app `gg.praetorium` with Play App Signing; record the app-signing (not upload-key) SHA-256 fingerprint.
7. From `mobile/`, run `pnpm dlx eas-cli@23.2.0 init`. Never commit generated credentials or a review-account password.
8. Create an App Store Connect team API key with Admin access and Certificates, Identifiers & Profiles access.
9. Add to the repository's `main-only` GitHub environment the secrets `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID`, `APP_STORE_CONNECT_KEY_BASE64`, `EXPO_TOKEN`, and `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` (a Google Cloud service-account key invited to Play Console with testing-track release access).
10. Set `ANDROID_APP_CERTIFICATE_SHA256_FINGERPRINTS` in production (comma-separated only during a signing transition).
11. Enable Push Notifications for the App ID, add an APNs key as the Expo project's iOS push key, and from `mobile/` run `pnpm dlx eas-cli@23.2.0 credentials:configure-build -p ios -e production` with `EXPO_ASC_API_KEY_PATH`, `EXPO_ASC_KEY_ID`, `EXPO_ASC_ISSUER_ID`, `EXPO_APPLE_TEAM_ID`, `EXPO_APPLE_TEAM_TYPE`, and `EXPO_NO_CAPABILITY_SYNC=1` (capability sync tries to disable Sign in with Apple).
12. Turn on Expo enhanced push security and set a Viewer-role Expo robot token as `EXPO_PUSH_ACCESS_TOKEN` in production.
13. Upload the FCM V1 service-account key for the Firebase project in `mobile/google-services.json` to Expo.
14. Provision the iPhone app, Watch and widget targets by dispatching `mobile.yml` with `-f provision_extensions=true`, and again after changing any capability, since that invalidates their profiles.

## Delivery

- iOS builds run on GitHub's `xcode-27` runner, a public preview, because App Store uploads need the iOS 27 SDK from April 2027. If the image breaks a build, point `mobile.yml` and `mobile-validation.yml` back at `macos-26` until it's fixed.
- `mobile.yml` runs one job per platform and channel, canary and stable, and only from `main`: its jobs hold the store and Expo keys, which are secrets of the `main-only` environment ([storage keys](../deployment.md#storage-keys)). GitHub refuses a dispatch from another branch, and the jobs refuse a `revision` that isn't the full SHA of a commit on `main`, so a canary can't carry unmerged work. Before a merge, `mobile-validation.yml` builds the pull request's app without any of those keys and uploads nothing. Each release dispatches it when any platform or channel, or the App Store listing, lacks the release's mobile inputs; GitHub runs one delivery at a time. It never submits for public review.
- A change to the shell alone takes a `'@praetorium/mobile'` changeset, which needs no area tag and moves the app version in `mobile/package.json` and `mobile/app.json`. A release whose changesets all name the mobile app keeps the web app's version, so it is tagged `mobile-v<version>` (`scripts/releaseTag.ts`), deploys the web app unchanged and announces nothing on Discord. `pnpm changesets:check` refuses a changeset for any package that script cannot tag.
- Every binary, update and listing sync on `main` leaves its own GitHub deployment receipt, and the plan skips what a receipt covers. To retry a failed run, dispatch it with `-f force_build=false`: it redoes only what no receipt covers.
- A new runtime or app version builds a binary; otherwise compatible JavaScript ships as an OTA update on the channel. The app version is `mobile/package.json`'s, which only a `@praetorium/mobile` changeset raises. Once the App Store releases a version, Apple refuses every new build of it, so iOS delivery fails before building when the App Store already has the app version: add a `@praetorium/mobile` changeset and let the release raise it. Fastlane uploads iOS binaries to TestFlight, Android canaries to Play's internal track and Android stable builds to closed testing, from which Play Console promotes them to production.
- Apple takes listing changes only on a version being prepared for submission. Without one, the listing step warns on the run, names each version and its state, changes nothing and leaves a pending receipt, so every later delivery tries again. A web release alone doesn't start one: after creating the version in App Store Connect, dispatch `mobile.yml` with `-f force_build=false` to sync at once. Any other failed sync fails the run.
- Each stable delivery prints what the stores hold on its run's summary page: the iOS versions with state and build, and the version codes on Google Play's production, closed and internal tracks. After several deliveries within an hour, Google's quota can leave tracks unread, which only warns. `scripts/storeVersions.ts` only reads.
- `-f force_build=false` publishes an OTA update after changing public JavaScript variables in EAS.
- The shell's own PostHog SDK reads `EXPO_PUBLIC_POSTHOG_API_KEY` and `EXPO_PUBLIC_POSTHOG_HOST` from the EAS `production` and `preview` environments. They must equal the repository variables `VITE_POSTHOG_PROJECT_TOKEN` and `VITE_POSTHOG_HOST`: PostHog drops a revoked key's events without an error, so change both places when the project token changes.
- When local credentials fail, use the workflow's signing secrets before asking for an Apple login or new key.

## Production identity checks

```sh
curl --fail --silent --show-error https://praetorium.gg/.well-known/apple-app-site-association
curl --fail --silent --show-error https://praetorium.gg/.well-known/assetlinks.json
```

Both return `200` `application/json` without a redirect, with the release team ID, `gg.praetorium`, and only Play or release signing fingerprints.

## Store listing

`mobile/store.config.json` is the source for the Apple listing and the Google Play full description. Enter in Play Console:

- App name `Praetorium`; category Tools
- Short description: `Build Warhammer 40,000 armies and track games from setup to final score.`
- Privacy policy `https://praetorium.gg/privacy`; account deletion `https://praetorium.gg/delete-account`; support `https://praetorium.gg/support`

Keep the unofficial-product disclaimer and Games Workshop attribution in every locale; never use Games Workshop logos or imply sponsorship. Screenshots come from the native app (including a 13-inch iPad set) without private emails, invitation tokens, unrevealed rosters, or test-provider consent screens.

### Store pictures

The screenshots, preview videos and artwork are scripted, so change a script and rerun it instead of taking one by hand. `scripts/lib/store/shots.ts` lists every shot and scene, and `scripts/lib/store/demo.ts` the legal rosters and the battle they show.

1. Start the preview with `just dev`, then run `just store-demo <address>`.
2. Install the native debug app on an iPhone 6.9-inch and an iPad 13-inch simulator and on an Android emulator, pointed at that address. Set each status bar to 9:41 with full signal and battery.
3. Run `just store-screenshots "<agent-device command>" <directory>` for each device, where the command is [agent-device](https://github.com/callstack/agent-device) with the flags that pick the device. Add `--density 3` for the iPhone, `--density 2` for the iPad and `--serial <emulator>` for Android. Run the emulator on its own when memory is short.
4. Run `just store-preview "<agent-device command>" <video.mp4> iphone`, and again with `ipad`. It needs `ffmpeg`.
5. Run `just store-artwork <iPhone screenshots> <directory>`.

Google Play takes eight screenshots of 9:16. Set the emulator with `adb shell wm size 1080x1920` and `wm density 380` for a phone, or `1440x2560` and `224` for a tablet, and `reset` both afterwards. Set the status bar's demo mode after each size change, because a change made during it draws the icons twice.

App Store Connect takes new pictures only on a version being prepared for submission, and keeps the Apple Watch ones from the last version. Play Console saves them as a draft of the store listing. Upload Play's screenshots first and attach them in order afterwards, because an upload lists them in the order they finish.

## Privacy answers

Apple, all linked to the user and not used for tracking:

| Data                                | Purpose                                      |
| ----------------------------------- | -------------------------------------------- |
| Name and email address              | App functionality                            |
| User ID                             | App functionality and analytics              |
| Photos or videos                    | App functionality (optional profile picture) |
| Gameplay content                    | App functionality                            |
| Product interaction                 | Analytics                                    |
| Crash, performance, and diagnostics | App functionality and analytics              |

Google Play Data safety: name, email, user IDs, photos, other user-generated content, app interactions, crash logs, diagnostics, and device or other identifiers. Profile pictures optional; account, roster, battle, and session data required. Encrypted in transit, deletable on request, not sold, no advertising; PostHog and hosting and email providers are service providers. The app creates accounts; web deletion resource `https://praetorium.gg/delete-account`.

Content rating: 13 and over; no chat, ads, purchases, gambling, or matchmaking. Public groups list their members to anyone. Do not understate fantasy-combat violence.

## Review access

1. Create one production review account with verified email/password, two rosters, one active practice battle, one finished battle, and one group; two-factor off.
2. Give it to both App Store Connect and Play Console App access; test it just before submission and keep it active until reviews and appeals finish.
3. Review notes: sign in with the review credentials, then open Battles → the active battle to test live tracking alone. Mention the production service URL, native features (verified links, system-browser authentication, sharing, printing, haptics, wake lock, EAS Update), account deletion under Profile → Delete account, no purchases, ads, or chat, data licences at `https://github.com/richardsolomou/praetorium.gg/blob/main/catalogue/sources.json`, and no Games Workshop affiliation.

## Physical-device gate

On the exact TestFlight and Play internal-testing builds, on physical iOS and Android devices:

1. Every sign-in provider, email/password and Apple signup, two-factor, link/unlink, password reset, sign-out, account deletion.
2. A battle between an iPhone and an Android phone, each updating after every command, including after backgrounding and after network loss mid-mutation (no duplicate command).
3. Battle, roster, group invitation, password-reset, and provider-callback links from cold and warm starts.
4. Sharing, printing (inspect every page of a saved PDF), profile picture upload, Take Photo from the feedback form, profile picture and collection, export copy, Android Back, no iOS swipe into an empty WebView document.
5. Wake lock only in a seated battle; a light haptic per command, a success haptic on scoring and the battle's start and end, a warning on a refused command, and a tick on the tab bar, toggles, tabs and counters.
6. Notifications: the offer under the bell and Not now persist; each notice arrives once, never to the actor, opens its page; nothing after disabling or signing out.
7. Safe areas, keyboards, text scaling, VoiceOver, TalkBack, contrast, touch targets.
8. Current web against the oldest supported shell, and the release shell against deployed web.
9. Apple Watch: wrist-down refresh, paired delivery, haptics.

Record build numbers, devices, OS versions, date, and tester beside the release ticket. Submit neither build for public review until every step passes.
