# ADR 0005 — iOS port strategy from an Android-only upstream

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

MissingCore/Music supports Android only. TrK0 needs iOS with the same UI shell and full native capabilities. There is currently no Apple ID or local Mac available; iOS builds run on cloud macOS runners.

## Decision

- Keep the MissingCore React Native/Expo UI shared across both platforms.
- Add an `ios/` native project with Swift modules for: audio (`AVPlayer`/`AVAudioEngine`), background playback, WidgetKit widgets, Live Activities / Dynamic Island, CarPlay, local network permissions, and media/file access.
- Replace Android-only dependencies with iOS shims or conditional imports behind small typed modules.
- Use cloud macOS CI (GitHub Actions) for unsigned iOS Simulator builds from M0; simulator builds need no Apple account.
- Real-device testing starts with a free Apple ID (7-day personal team builds); TestFlight, push, and CarPlay require the $99/year Apple Developer Program. Request the CarPlay entitlement early in M7.
- Implement platform equivalents where Android mechanisms do not exist on iOS (e.g., in-app DSP instead of system-wide EQ, share/save guidance instead of ringtone setting, AirPlay instead of Cast).

## Consequences

- iOS-specific native work is a major, ongoing lane beginning in M1/M2.
- QA on iOS is Simulator-based until an Apple account exists; device-specific issues may surface later.
- Every iOS platform limit is documented as a platform constraint, not a feature cut.
