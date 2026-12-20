# Android app

**Status: NOT_INSPECTED on a phone or emulator.** The app shows the same pages, so the phone findings apply, but nothing here is a device test.

Read in code: Back closes what is open, then goes back, then leaves (`app/native/hardware.ts`); `MainActivity` keeps the page clear of the system bars and keyboard; new-tab links open inside the app; target SDK 37; web view 111 or newer.

To check on a real phone, after M11: Back from a dialog, menu and sub-page; keyboard over the last field of a long form; gesture and three-button bars against the bottom bar; photo and file upload; leaving mid-form and returning; font size 130 %; rotation; light and dark status bar.

Issue #66 is tracked through UX-001, 002, 003, 006 and 017.
