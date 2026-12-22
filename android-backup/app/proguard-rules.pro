# Project-specific ProGuard / R8 rules for Mero Kitab
# (Expo SDK 57 + React Native 0.86 + Hermes + New Architecture).
# The previous file only kept reanimated/turbomodule, so any release build
# with minifyEnabled=true would strip Hermes, Expo modules, Fresco, OkHttp,
# Gson and Google Mobile Ads classes and crash on startup.

-keepattributes Signature, *Annotation*, EnclosingMethod, InnerClasses, SourceFile, LineNumberTable
-dontwarn org.conscrypt.**
-dontwarn org.openjsse.**
-dontwarn com.facebook.**
-dontwarn expo.**
-dontwarn com.google.android.gms.**

# --- React Native core ---
-keep class com.facebook.hermes.unicode.** { *; }
-keep class com.facebook.jni.** { *; }
-keep class com.facebook.react.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }
-keep class com.facebook.react.fabric.** { *; }
-keep class com.facebook.react.views.** { *; }
-keep class com.facebook.react.modules.** { *; }
-keep class com.facebook.react.uimanager.** { *; }
-keep class com.facebook.react.bridge.** { *; }
-keepclasseswithmembernames class * {
  native <methods>;
}
-keepclassmembers class * {
  @com.facebook.react.bridge.ReactMethod <methods>;
  @com.facebook.proguard.annotations.DoNotStrip <methods>;
  @com.facebook.proguard.annotations.DoNotStripClass <methods>;
}

# --- Reanimated / Worklets ---
-keep class com.swmansion.reanimated.** { *; }
-keep class com.swmansion.worklets.** { *; }
-keep class com.swmansion.animation.** { *; }
-keepnames class com.swmansion.reanimated.** { *; }

# --- Hermes ---
-keep class com.facebook.hermes.** { *; }
-keepclassmembers class com.facebook.hermes.** { *; }

# --- Expo modules (autolinking uses reflection) ---
-keep class expo.modules.** { *; }
-keepclassmembers class expo.modules.** { *; }
-dontwarn expo.modules.**

# --- Fresco (expo-image / react-native image pipeline) ---
-keep class com.facebook.drawee.** { *; }
-keep class com.facebook.fresco.** { *; }
-keep class com.facebook.imagepipeline.** { *; }

# --- OkHttp / Okio (Expo updates, networking) ---
-dontwarn okhttp3.**
-dontwarn okio.**
-keep class okhttp3.** { *; }
-keep class okio.** { *; }
-keepattributes Signature
-keepattributes *Annotation*

# --- Gson / kotlinx-serialization (expo-router, updates manifest) ---
-keep class com.google.gson.** { *; }
-keep class kotlinx.serialization.** { *; }
-keepattributes RuntimeVisibleAnnotations, AnnotationDefault

# --- Google Mobile Ads (react-native-google-mobile-ads) ---
-keep class com.google.android.gms.ads.** { *; }
-keep class com.google.ads.** { *; }

# --- Gesture Handler / Screens / SafeArea / SVG (reflection + view managers) ---
-keep class com.swmansion.gesturehandler.** { *; }
-keep class com.swmansion.rnscreens.** { *; }
-keep class com.th3rdwave.safeareacontext.** { *; }
-keep class com.horcrux.svg.** { *; }

# --- AsyncStorage ---
-keep class com.reactnativecommunity.asyncstorage.** { *; }

# Add any project specific keep options here:

# reactnative.pro — canonical React Native / Hermes keep rules.
# Referenced from android/app/build.gradle release proguardFiles alongside
# proguard-rules.pro. Splitting keeps here mirrors the classic RN template
# and prevents R8 from stripping the New Architecture / Hermes entry points
# when android.enableMinifyInReleaseBuilds=true.

# Hermes engine entry points
-keep class com.facebook.hermes.HermesExecutor { *; }
-keep class com.facebook.hermes.HermesExecutorFactory { *; }
-keep class com.facebook.hermes.reactexecutor.HermesExecutorFactory { *; }
-keep class com.facebook.hermes.instrumentation.HermesSamplingProfiler { *; }

# React Native host / application entry points (referenced by reflection)
-keep class com.facebook.react.ReactApplication { *; }
-keep class com.facebook.react.ReactNativeHost { *; }
-keep class com.facebook.react.ReactHost { *; }
-keep class com.facebook.react.defaults.DefaultReactNativeHost { *; }
-keep class com.facebook.react.defaults.DefaultNewArchitectureEntryPoint { *; }
-keep class com.facebook.react.defaults.DefaultReactActivityDelegate { *; }
-keep class com.facebook.react.ReactActivityDelegate { *; }
-keep class com.facebook.react.ReactActivity { *; }

# Native modules / view managers accessed via reflection
-keep class * extends com.facebook.react.bridge.NativeModule { *; }
-keep class * extends com.facebook.react.bridge.BaseJavaModule { *; }
-keep class * extends com.facebook.react.uimanager.ViewManager { *; }
-keep class * extends com.facebook.react.uimanager.BaseViewManagerDelegate { *; }
-keep class * extends com.facebook.react.uimanager.BaseViewManager { *; }

# Codegen-generated specs (TurboModules / Fabric components)
-keep class com.facebook.react.CodegenGeneratorTestHelper { *; }
-keep class * implements com.facebook.react.bridge.ReactModuleWithSpec { *; }
-keep class * implements com.facebook.react.turbomodule.core.interfaces.TurboModule { *; }
-keep class com.facebook.react.turbomodule.core.** { *; }

# SoLoader / fbjni native loading
-keep class com.facebook.soloader.** { *; }
-keep class com.facebook.soloader.SoLoader { *; }
-keep class com.facebook.jni.HybridData { *; }

