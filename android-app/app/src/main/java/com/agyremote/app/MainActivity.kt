package com.agyremote.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.speech.RecognizerIntent
import android.view.HapticFeedbackConstants
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private lateinit var rootContainer: FrameLayout
    private lateinit var webView: WebView

    private val prefs by lazy { getSharedPreferences("agy_remote_prefs", Context.MODE_PRIVATE) }
    private val bgExecutor = Executors.newSingleThreadExecutor()
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var lastAutoBootAt = 0L

    private val voiceLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode == Activity.RESULT_OK) {
                val matches = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
                val transcript = matches?.firstOrNull().orEmpty()
                if (transcript.isNotBlank()) {
                    val safeJson = JSONObject.quote(transcript)
                    webView.post {
                        webView.evaluateJavascript("window.__onAndroidVoiceResult($safeJson);", null)
                    }
                }
            }
        }

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val cb = filePathCallback
            filePathCallback = null
            if (cb == null) return@registerForActivityResult
            if (result.resultCode == Activity.RESULT_OK && result.data != null) {
                val data = result.data!!
                val clip = data.clipData
                if (clip != null && clip.itemCount > 0) {
                    val uris = Array(clip.itemCount) { idx -> clip.getItemAt(idx).uri }
                    cb.onReceiveValue(uris)
                } else if (data.data != null) {
                    cb.onReceiveValue(arrayOf(data.data!!))
                } else {
                    cb.onReceiveValue(null)
                }
            } else {
                cb.onReceiveValue(null)
            }
        }

    private val permissionsLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { results ->
            if (results[TermuxBridge.PERMISSION_RUN_COMMAND] == true) {
                ensureTermuxBridgeRunningInBackground(force = true)
            }
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val bgDark = Color.BLACK
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = bgDark
        window.navigationBarColor = bgDark
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        createNotificationChannel()
        requestStartupPermissions()

        rootContainer = FrameLayout(this).apply {
            setBackgroundColor(bgDark)
        }

        webView = WebView(this).apply {
            setBackgroundColor(bgDark)
            overScrollMode = WebView.OVER_SCROLL_NEVER
        }

        rootContainer.addView(
            webView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        setContentView(rootContainer)

        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            view.updatePadding(
                left = bars.left,
                top = bars.top,
                right = bars.right,
                bottom = maxOf(bars.bottom, ime.bottom)
            )
            insets
        }

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            allowFileAccess = false
            allowContentAccess = true
            mediaPlaybackRequiresUserGesture = false
            builtInZoomControls = false
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = true
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback
                return try {
                    val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, false)
                    }
                    fileChooserLauncher.launch(Intent.createChooser(intent, "Select image or file"))
                    true
                } catch (_: Exception) {
                    this@MainActivity.filePathCallback = null
                    false
                }
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val url = request.url.toString()
                if (url.startsWith("https://appassets.androidplatform.net/")) {
                    return false
                }
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                    true
                } catch (_: Exception) {
                    false
                }
            }
        }

        webView.addJavascriptInterface(AndroidJsBridge(), "AndroidBridge")
        webView.loadUrl("https://appassets.androidplatform.net/assets/ui/index.html")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript(
                    """
                    (function(){
                      var pop = document.querySelector('.popover-menu:not([hidden])');
                      if (pop) {
                        pop.hidden = true;
                        var pbd = document.getElementById('popover-backdrop');
                        if (pbd) pbd.hidden = true;
                        return 'handled';
                      }
                      var dlg = document.querySelector('dialog[open]');
                      if (dlg) { dlg.close(); return 'handled'; }
                      var app = document.getElementById('app');
                      if (app && (app.classList.contains('sidebar-open') || (window.innerWidth <= 1020 && app.classList.contains('aux-open')))) {
                        app.classList.remove('sidebar-open');
                        if (window.innerWidth <= 1020) app.classList.remove('aux-open');
                        var bd = document.getElementById('drawer-backdrop');
                        if (bd) bd.hidden = true;
                        return 'handled';
                      }
                      return 'exit';
                    })();
                    """.trimIndent()
                ) { result ->
                    if (result != "\"handled\"") {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            }
        })
    }

    override fun onResume() {
        super.onResume()
        ensureTermuxBridgeRunningInBackground(force = false)
        webView.post {
            webView.evaluateJavascript("window.__onAndroidAppResume && window.__onAndroidAppResume();", null)
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        bgExecutor.shutdownNow()
    }

    private fun getSavedBridgeUrl(): String {
        return try {
            val raw = prefs.getString("settings_json", "") ?: ""
            if (raw.isNotBlank()) {
                JSONObject(raw).optString("bridgeUrl", "http://127.0.0.1:8787")
            } else {
                "http://127.0.0.1:8787"
            }
        } catch (_: Exception) {
            "http://127.0.0.1:8787"
        }
    }

    /**
     * Automatically and silently boots Termux `agy-bridge` in the background whenever the user
     * opens or resumes AGY Remote — without ever leaving the app or opening Termux!
     */
    private fun ensureTermuxBridgeRunningInBackground(force: Boolean) {
        val bridgeUrl = getSavedBridgeUrl()
        // Only auto-start local Termux bridge when pointing at loopback
        if (!bridgeUrl.contains("127.0.0.1") && !bridgeUrl.contains("localhost")) return
        if (!TermuxBridge.isTermuxInstalled(this)) return
        if (!TermuxBridge.hasRunCommandPermission(this)) return

        val now = System.currentTimeMillis()
        if (!force && now - lastAutoBootAt < 8000L) return
        lastAutoBootAt = now

        bgExecutor.execute {
            if (!TermuxBridge.isBridgeReachable(bridgeUrl)) {
                val started = TermuxBridge.runBridgeAction(this, "start", silent = true)
                if (started) {
                    // Wait briefly then notify WebView to sync immediately
                    for (attempt in 0 until 6) {
                        try { Thread.sleep(500) } catch (_: InterruptedException) { return@execute }
                        if (TermuxBridge.isBridgeReachable(bridgeUrl)) {
                            runOnUiThread {
                                webView.evaluateJavascript("window.__onAndroidBridgeReady && window.__onAndroidBridgeReady();", null)
                            }
                            return@execute
                        }
                    }
                }
            }
        }
    }

    private fun requestStartupPermissions() {
        val toRequest = mutableListOf<String>()
        if (TermuxBridge.isTermuxInstalled(this) && !TermuxBridge.hasRunCommandPermission(this)) {
            toRequest.add(TermuxBridge.PERMISSION_RUN_COMMAND)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            toRequest.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (toRequest.isNotEmpty()) {
            permissionsLauncher.launch(toRequest.toTypedArray())
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Agy Responses",
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = "Notifies when a background task completes"
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(channel)
        }
    }

    inner class AndroidJsBridge {

        @JavascriptInterface
        fun startTermuxBridge() {
            runOnUiThread {
                if (!TermuxBridge.hasRunCommandPermission(this@MainActivity)) {
                    permissionsLauncher.launch(arrayOf(TermuxBridge.PERMISSION_RUN_COMMAND))
                    return@runOnUiThread
                }
                TermuxBridge.runBridgeAction(this@MainActivity, "start", silent = false)
                ensureTermuxBridgeRunningInBackground(force = true)
            }
        }

        @JavascriptInterface
        fun autoInstallBridge(): Boolean {
            if (!TermuxBridge.hasRunCommandPermission(this@MainActivity)) {
                runOnUiThread {
                    permissionsLauncher.launch(arrayOf(TermuxBridge.PERMISSION_RUN_COMMAND))
                }
                return false
            }
            var ok = false
            val latch = java.util.concurrent.CountDownLatch(1)
            runOnUiThread {
                ok = TermuxBridge.autoInstallAndStart(this@MainActivity)
                latch.countDown()
            }
            try { latch.await(2, java.util.concurrent.TimeUnit.SECONDS) } catch (_: Exception) {}
            return ok
        }

        @JavascriptInterface
        fun openTermuxDownloadPage() {
            openExternalUrl("https://github.com/termux/termux-app/releases/latest")
        }

        @JavascriptInterface
        fun openTermuxApiDownloadPage() {
            openExternalUrl("https://github.com/termux/termux-api/releases/latest")
        }

        @JavascriptInterface
        fun isTermuxApiInstalled(): Boolean {
            return try {
                packageManager.getPackageInfo("com.termux.api", 0)
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun openExternalUrl(url: String) {
            val trimmed = url.trim()
            if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) return
            runOnUiThread {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(trimmed)))
                } catch (_: Exception) {
                    Toast.makeText(this@MainActivity, "Could not open browser", Toast.LENGTH_SHORT).show()
                }
            }
        }

        @JavascriptInterface
        fun readClipboard(): String {
            var result = ""
            val latch = java.util.concurrent.CountDownLatch(1)
            runOnUiThread {
                try {
                    val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                    val clip = cm.primaryClip
                    if (clip != null && clip.itemCount > 0) {
                        result = clip.getItemAt(0).coerceToText(this@MainActivity)?.toString().orEmpty()
                    }
                } catch (_: Exception) {}
                latch.countDown()
            }
            try { latch.await(1, java.util.concurrent.TimeUnit.SECONDS) } catch (_: Exception) {}
            return result
        }

        @JavascriptInterface
        fun stopTermuxBridge() {
            runOnUiThread {
                TermuxBridge.runBridgeAction(this@MainActivity, "stop", silent = false)
            }
        }

        @JavascriptInterface
        fun openTermux() {
            runOnUiThread {
                TermuxBridge.openTermux(this@MainActivity)
            }
        }

        @JavascriptInterface
        fun getTermuxPermissionStatus(): String {
            return JSONObject().apply {
                put("termuxInstalled", TermuxBridge.isTermuxInstalled(this@MainActivity))
                put("runCommandGranted", TermuxBridge.hasRunCommandPermission(this@MainActivity))
            }.toString()
        }

        @JavascriptInterface
        fun requestTermuxPermission() {
            runOnUiThread {
                permissionsLauncher.launch(arrayOf(TermuxBridge.PERMISSION_RUN_COMMAND))
            }
        }

        @JavascriptInterface
        fun keepScreenOn(enabled: Boolean) {
            runOnUiThread {
                if (enabled) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
            }
        }

        @JavascriptInterface
        fun copyToClipboard(text: String) {
            runOnUiThread {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("Agy", text))
            }
        }

        @JavascriptInterface
        fun shareText(title: String, text: String) {
            runOnUiThread {
                val sendIntent = Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    putExtra(Intent.EXTRA_SUBJECT, title)
                    putExtra(Intent.EXTRA_TEXT, text)
                }
                startActivity(Intent.createChooser(sendIntent, title))
            }
        }

        @JavascriptInterface
        fun hapticTick() {
            runOnUiThread {
                webView.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
            }
        }

        @JavascriptInterface
        fun startVoiceInput() {
            runOnUiThread {
                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(
                        RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                        RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                    )
                    putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak your message...")
                }
                try {
                    voiceLauncher.launch(intent)
                } catch (_: Exception) {
                    Toast.makeText(
                        this@MainActivity,
                        "Voice input is not available on this device",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
        }

        @JavascriptInterface
        fun saveSettings(json: String) {
            prefs.edit().putString("settings_json", json).apply()
        }

        @JavascriptInterface
        fun loadSettings(): String {
            return prefs.getString("settings_json", "") ?: ""
        }

        @JavascriptInterface
        fun notifyTurnComplete(title: String, body: String) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.POST_NOTIFICATIONS
                ) != PackageManager.PERMISSION_GRANTED
            ) {
                return
            }
            val openIntent = Intent(this@MainActivity, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pi = PendingIntent.getActivity(
                this@MainActivity,
                0,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val notification = NotificationCompat.Builder(this@MainActivity, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_launcher_foreground)
                .setContentTitle(title)
                .setContentText(body)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build()
            NotificationManagerCompat.from(this@MainActivity)
                .notify((System.currentTimeMillis() and 0x7FFFFFFF).toInt(), notification)
        }
    }

    companion object {
        private const val CHANNEL_ID = "agy_turns"
    }
}
