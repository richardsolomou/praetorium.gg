# @praetorium/mobile

## 1.7.3

### Patch Changes

- f9b4ffc: When Google Play can't check the app, signing in now tells you to update the Play Store or use your password.

## 1.7.2

### Patch Changes

- 67ce9ce: [app] Menus in the iPhone app look and work as they do everywhere else again, with points easy to compare.

## 1.7.1

### Patch Changes

- 3f40ade: Swiping back on iPhone always shows the screen you are returning to, never a blank page or the one you just left.

## 1.7.0

### Minor Changes

- 32b7585: [app] Menus and short pick lists in the iPhone app open as the system's own, beside what you pressed.

## 1.6.8

### Patch Changes

- 6abaefb: The iPhone and Android apps open faster, online and offline, so you reach your lists and battles sooner.

## 1.6.7

### Patch Changes

- 88e7d85: Taps vibrate on phones with Android 13 or older, which felt nothing before.

## 1.6.6

### Patch Changes

- 53111cd: When a page keeps crashing, the app now stops and offers Try again instead of reloading forever.

## 1.6.5

### Patch Changes

- f96fd8f: The App Store and Google Play show the app's current screens in new screenshots, preview videos and artwork.

## 1.6.4

### Patch Changes

- 5984f38: Choosing Take Photo for a feedback screenshot, profile picture or collection photo on iPhone and iPad no longer closes the app.

## 1.6.3

### Patch Changes

- 8a23c8d: A provider sign-in that fails now tells you, even when your phone can't clear what the app saved for it.
- 525a3a9: Closing or cancelling a provider's sign-in on iPhone and iPad no longer shows a "Sign-in did not finish" alert.

## 1.6.2

### Patch Changes

- 7ad1d40: Closing a provider's sign-in page now always ends that sign-in, even when its answer reaches the app at the same moment.

## 1.6.1

### Patch Changes

- fe9d0e1: End an Android provider sign-in cleanly when the phone rebuilds Praetorium's screen mid-sign-in, such as after a font-size change, so the next tap opens sign-in again instead of doing nothing until the app restarts.

## 1.6.0

### Minor Changes

- 3121ffd: Sign in with Apple, Google or GitHub through a check that proves the request came from the real Praetorium app, on phones that support it, so another app on your phone can't catch your sign-in once Praetorium turns the check on.

### Patch Changes

- d411c81: Sign the app with the App Attest capability and the web credentials domain, so a later update can sign in through providers over https.

## 1.5.1

### Patch Changes

- d54f37b: Update the app's built-in libraries to their latest releases.

## 1.5.0

### Minor Changes

- 842ba08: Pinch to zoom in the app to read small text more easily.

### Patch Changes

- df223e9: Signing in with Google, Apple, Discord or GitHub on older Android phones returns to the app instead of stalling on the sign-in page.
- e6e0370: Coming back to the app no longer stops an offline download that was still running.

## 1.4.4

### Patch Changes

- 4a7436d: The app's opening screen matches the new look: plain text and a single progress line.

## 1.4.3

### Patch Changes

- 97bcdfc: Fix the Android app closing as soon as it opens.

## 1.4.2

### Patch Changes

- f4f9e11: Fix the iOS app closing as soon as it opens.

## 1.4.1

### Patch Changes

- c7a366e: Fix the app closing before its first screen appears.

## 1.4.0

### Minor Changes

- 83970e5: Save rosters, battles, preferences, and queued actions offline and synchronize them when connectivity returns.
