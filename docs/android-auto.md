# Android Auto

> [!IMPORTANT]
> Android Auto support is **experimental**. Issues reported here have lower priority, and TrK0 is not responsible for jankiness or behavior quirks while using the app with Android Auto.

Android Auto support will remain experimental for the foreseeable future. Keep these caveats in mind:

0. **Android Auto may not display all tracks** — probably a deliberate safety limit to reduce driver distraction.
1. Search and voice commands are not implemented.
2. Shuffle and repeat state can only be controlled from the Android app.
3. Changes made to lists in the Android app may not appear on Android Auto immediately. Relaunching the app resynchronizes the data.
   - This should rarely matter, since you should not be editing lists while driving.

> [!NOTE]
> The app works with Android Auto without extra configuration. If it does not appear, you may need to [enable Developer Mode and allow "Unknown Sources"](https://developer.android.com/training/cars/testing#developer-mode).

## Other notes

- [Why EQ (when enabled) sounds bad on Android Auto.](https://www.reddit.com/r/Android/comments/1q8h1vm/im_an_android_audio_dev_here_is_why_your_global/)

## Developer notes

Testing Android Auto requires the Desktop Head Unit (DHU) from Android Studio:

0. [Enable Android Auto developer mode](https://developer.android.com/training/cars/testing#developer-mode).
1. [Install the DHU](https://developer.android.com/training/cars/testing/dhu#install).
2. [Connect to the DHU from a device over USB](https://developer.android.com/training/cars/testing/dhu#connection-adb).

### Additional references

- [react-native-track-player Android Auto notes](https://github.com/lovegaoshi/react-native-track-player/blob/APM/docs/docs/guides/android-auto.md#necessary-declarations)

---

*Adapted from the MissingCore/Music documentation (AGPL-3.0-only).*

`See also`

[README](../README.md) · [Plan](./PLAN.md) · [Privacy](../PRIVACY.md) · [Upstream](./UPSTREAM.md)
