# Keep JavascriptInterface methods intact if minification is ever enabled
-keepclassmembers class com.agyremote.app.MainActivity$AndroidJsBridge {
    @android.webkit.JavascriptInterface <methods>;
}
