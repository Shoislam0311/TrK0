# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# react-native-reanimated
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }

# JNA ships desktop-only helpers that reference AWT classes absent on Android.
-dontwarn java.awt.**
-dontwarn javax.swing.**

# UniFFI-generated Kotlin bindings and JNA: JNA maps native symbols and
# structures via reflection on exact class/method names. Without keep rules,
# R8 renames them and every Trk0Core engine call fails with NoClassDefFoundError.
-keep class uniffi.** { *; }
-keep interface uniffi.** { *; }
-keepclassmembers class uniffi.** { *; }
-keep class com.sun.jna.** { *; }
-keep interface com.sun.jna.** { *; }
-keepclassmembers class com.sun.jna.** { *; }
-keepclasseswithmembernames class * {
    native <methods>;
}
-keep class expo.modules.trk0core.** { *; }
-dontwarn com.sun.jna.**

# Add any project specific keep options here:
