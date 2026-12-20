---
'@praetorium/mobile': patch
---

End an Android provider sign-in cleanly when the phone rebuilds Praetorium's screen mid-sign-in, such as after a font-size change, so the next tap opens sign-in again instead of doing nothing until the app restarts, and so a sign-in Android abandoned when it closed the app never answers the next one.
