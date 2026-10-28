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
