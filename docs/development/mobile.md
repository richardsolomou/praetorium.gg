# Mobile application

[Mobile release](mobile-release.md) owns distribution and store setup.

## Shell boundaries

- `mobile/ios` and `mobile/android` are disposable prebuild output; configure in `mobile/app.json` and `mobile/app.config.js`.
- Shared modules must run in Hermes; Node or browser support proves nothing.
- EAS links Expo modules precompiled against their own release's `expo-modules-core`, so move every `expo-*` package with `expo` to the versions that release bundles; a newer module crashes at launch. iOS delivery runs `scripts/checkExpoPrecompiledLinks.sh` before building.
- Web features check the specific capability in `src/client/nativeBridge.ts`, not `bridgeVersion`, and keep older installed shells usable.
- Do not add native battle state or a separate fetch path; refetch through the web handlers.
- On resume the shell sends `NATIVE_EVENTS.appResume` and a `visibilitychange`, never a made-up `offline` or `online`: the realtime client in `src/client/realtime.ts` reconnects on the first, queries refetch on the second, and network events stay the browser's own.
- The shell leaves zoom to the page. `src/styles.css` allows pinch zoom but not double-tap zoom in the shell, and keeps touch fields at 16px so iOS never zooms into one.
- On iOS, a back swipe previews the screen as it was drawn when its history entry was left, and WebKit skips entries a script added without a recent tap. Each tab keeps its own back stack: a reopened tab or a link into another tab pushes that tab's parents, and history pushed this way draws each screen from timers started during the tap only behind the `screen-cover` freeze and a frozen copy of the destination, since the web can't tell when the shell's snapshot is up; otherwise the parents join history undrawn so they never flash past, at the cost of their swipe previews.
- The iOS shell keeps a copy of every cookie the page sets and restores it on the next launch, but never drops one the page expires. Write a cookie's default value instead of expiring it, or keep a per-device choice in `src/client/storedValue.ts`.
- Haptics come from the four feels in `src/contracts/nativeBridge.ts`, each with one job; a shell without `haptic-styles` gets only the old confirmation, for `light` and `success`. Every enabled control ticks `selection` on press from one document listener (`PressHaptics`), so components add only the outcome feels.

## Authentication

- Tokens and verifiers stay in request bodies; only the non-secret exchange ID may appear in a query.
- Installed shells drop a link request without a `sessionToken` of 16 or more characters and put it in the address they open, so the web sends a placeholder there, never a session.
- Only the proof-bound exchange and consume endpoints accept a missing or null `Origin`; every other mutation keeps its origin check. WKWebView posts the exchange with a `null` `Origin` and `Sec-Fetch-Site: same-origin`, which passes. A post with neither `Origin` nor Fetch Metadata, as an older browser sends for another site's form, must carry a same-origin `Referer`, which the server's `Referrer-Policy: same-origin` gives the application's own pages and no other site.
- `NATIVE_SOCIAL_SIGN_IN_OFF` (`ios`, `android` or both) switches provider sign-in off per app: the sign-in page in that app offers no providers, and the server refuses its start and exchange. It reads the app from the user agent, which any app can set, so only switching both off holds against a hostile app. Production takes the repository variable on its next deploy.
- Remounting clears `sessionStorage`; keep the visitor roster in `localStorage`.
- The browser the shell opens for a provider is never signed in to Praetorium and links nothing: anyone can send an address that opens it. `answerShell` in `src/server/nativeAuthToken.ts` takes the provider's answer itself, ahead of Better Auth's callback, and keeps a session (sign-in) or a proof of identity (link) under the shell's challenge; only the shell's verifier collects it, in its own WebView. The endpoints that sign a caller in or link to them from a token alone refuse a request from any other site.
- The app claims the `praetorium.gg` pages as Android App Links and iOS universal links, and `src/server/mobileAssociations.ts` keeps `/native-auth` and the provider callbacks out of them: opened in the app's WebView, they lose the provider sign-in. Android 14 and earlier, and devices without Google Play services, ignore those rules, so the manifest in `mobile/app.json` claims each page route's prefix and the two email links instead of the whole host. A new top-level page needs its prefix there; `src/server/mobileAssociations.test.ts` fails until it has one.
- The callback scheme lives in `src/contracts/nativeAuth.ts`, which `mobile/app.json` registers. The shell routes a launch link and a link it receives while running with `isNativeAuthCallback`, never a string prefix.

## Saved application data

- Saved launches must preserve authentication, capabilities, cookies, and origin checks.
- The shell stores only the saved application; its download's parts stay in the web view's Cache Storage, which hosted pages and the saved application share.
- An installed shell reads the saved sync queue back with the schema it shipped with, so it drops any field added since. The sync engine must not rely on a new field alone: an action that changes documents beside its own is also named in `src/client/offline/changedBeside.ts`.
- Run `just e2e-native-offline-ios` after changing saved launch or storage, and test an upgrade with a previous build's reference download intact.

## Notifications

- Request permission only after the player chooses to. Notices exclude the automated seats of a battle played alone and carry only what the recipient may read.
- Every notice is kept for its recipients (`storeNotices`), then pushed, so the web bell, the app's list and push agree. A new kind needs only `noticeSubjectSchema` and `noticeMessage` in `src/core/notifications.ts`; a kind about something that can be deleted also needs a case in `noticeSubjectExists`. The list keeps the sealed event or group name from when the notice was sent, so a recipient who loses access never reads a later one.
- An app device belongs to the sign-in session that registered it: `pushTargets` skips it once that session ends or expires, ending a session deletes it (`forgetSession` in `src/server/auth.ts`), `NativePushRegistration` registers it again whenever the session changes, such as after a password change or a two-factor toggle, a password reset that claims the account deletes all of its devices, and the launch check of a shell whose notifications are off unbinds its session's device without a token. Rows registered before sessions were recorded have none and keep sending until the device registers again. Receipt checks stay in memory, since they only prune dead devices.
- The server marks a notice read where the action it asks for is handled (`resolveNotices`), so any page, the app and MCP clear it alike.
- A push carries its stored notice as `noticeId` in its data and as `notice` in its path, which the opened page marks read; installed shells need no update for that. A shell with `notice-sync` takes the read ids and unread count after each refetch, dismisses delivered pushes for read notices and sets the icon badge. That is JavaScript in the shell, so it ships with the next `mobile.yml` delivery as an update, without a new binary.
- The Watch follows the last live battle the phone opened, seated or spectated, until another battle replaces it or the account signs out (`clearWatchBattle`). Objectives and reminders come only from the phone, and only for a seated viewer.
- While the phone is quiet, the Watch polls `/api/watch/battles/$token`. It is the one read outside server functions: it reuses `mayWatch` and returns counters a spectator already sees, never names, cards, or rules text. Its fields come from `watchLive`, which the phone's snapshot shares.
- The Lock Screen (iOS Live Activity, Android ongoing notification) takes the same snapshot as the Watch whenever the shell has `battle-activity`, but only for a seated viewer, and ends when it finishes or the phone stops following it. It changes only while the app runs; nothing pushes it from the server. The Live Activity's attributes are one Swift file that the `PraetoriumWidgets` extension (`plugins/withWidgets.js`) compiles from the app module, since ActivityKit matches the two by type.
- The home screen widget draws what Home last published (`homeWidget`, sent while the shell has `home-widget`) and never fetches. iOS shares it through the `group.gg.praetorium` App Group, which the app and `PraetoriumWidgets` must both be entitled to; Android keeps it in the module's preferences and redraws on each save.
- Keep the Watch snapshot at `version: 1` and add only optional fields; installed watches reject any other version, and older shells strip unknown keys.

## Check it

- Before pushing native-shell, dependency, or configuration changes, run `just e2e-native-auth-ios`; set `NATIVE_AUTH_SIMULATOR_UDID` when several simulators are booted.
- Run `just e2e-native-guest-draft-ios` after changing callback delivery, WebView storage, or the visitor draft.
- Simulators do not prove SecureStore, real providers, verified links, or push delivery; use the [physical-device gate](mobile-release.md#physical-device-gate).
