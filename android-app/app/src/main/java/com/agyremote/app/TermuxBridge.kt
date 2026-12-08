package com.agyremote.app

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.widget.Toast
import androidx.core.content.ContextCompat
import java.net.HttpURLConnection
import java.net.URL

object TermuxBridge {
    const val PERMISSION_RUN_COMMAND = "com.termux.permission.RUN_COMMAND"
    private const val TERMUX_PACKAGE = "com.termux"
    private const val RUN_COMMAND_SERVICE = "com.termux.app.RunCommandService"
    private const val ACTION_RUN_COMMAND = "com.termux.RUN_COMMAND"
    private const val EXTRA_PATH = "com.termux.RUN_COMMAND_PATH"
    private const val EXTRA_ARGUMENTS = "com.termux.RUN_COMMAND_ARGUMENTS"
    private const val EXTRA_WORKDIR = "com.termux.RUN_COMMAND_WORKDIR"
    private const val EXTRA_BACKGROUND = "com.termux.RUN_COMMAND_BACKGROUND"

    private const val BRIDGE_BIN = "/data/data/com.termux/files/usr/bin/agy-bridge"
    private const val TERMUX_BASH = "/data/data/com.termux/files/usr/bin/bash"
    private const val TERMUX_HOME = "/data/data/com.termux/files/home"

    fun hasRunCommandPermission(context: Context): Boolean {
        return ContextCompat.checkSelfPermission(context, PERMISSION_RUN_COMMAND) ==
            PackageManager.PERMISSION_GRANTED
    }

    fun isTermuxInstalled(context: Context): Boolean {
        return try {
            context.packageManager.getPackageInfo(TERMUX_PACKAGE, 0)
            true
        } catch (_: Exception) {
            false
        }
    }

    fun isBridgeReachable(baseUrl: String = "http://127.0.0.1:8787"): Boolean {
        return try {
            val clean = baseUrl.trimEnd('/')
            val conn = (URL("$clean/api/health").openConnection() as HttpURLConnection).apply {
                connectTimeout = 600
                readTimeout = 600
                requestMethod = "GET"
            }
            val code = conn.responseCode
            conn.disconnect()
            code in 200..299
        } catch (_: Exception) {
            false
        }
    }

    /**
     * Silently executes `agy-bridge <action>` via Termux's background RunCommandService.
     * Never opens Termux UI unless `fallbackOpenTermux` is true and permission fails.
     */
    fun runBridgeAction(
        context: Context,
        action: String,
        silent: Boolean = false
    ): Boolean {
        val intent = Intent(ACTION_RUN_COMMAND).apply {
            setClassName(TERMUX_PACKAGE, RUN_COMMAND_SERVICE)
            putExtra(EXTRA_PATH, BRIDGE_BIN)
            putExtra(EXTRA_ARGUMENTS, arrayOf(action))
            putExtra(EXTRA_WORKDIR, TERMUX_HOME)
            putExtra(EXTRA_BACKGROUND, true)
        }
        return dispatchTermuxIntent(context, intent, silent, "agy-bridge $action")
    }

    /**
     * Silently runs a bash one-liner inside Termux background to install/update and start agy-bridge.
     * Also checks python3 and installs it if missing.
     */
    fun autoInstallAndStart(context: Context): Boolean {
        val script =
            "command -v python3 >/dev/null 2>&1 || (pkg update -y && pkg install -y python); " +
                "mkdir -p ~/agy-remote/termux-bridge && " +
                "curl -fsSL https://raw.githubusercontent.com/ulanvamos/agy-remote/main/termux-bridge/agy_bridge.py -o ~/agy-remote/termux-bridge/agy_bridge.py && " +
                "curl -fsSL https://raw.githubusercontent.com/ulanvamos/agy-remote/main/termux-bridge/install.sh -o ~/agy-remote/termux-bridge/install.sh && " +
                "bash ~/agy-remote/termux-bridge/install.sh && " +
                "(command -v agy >/dev/null 2>&1 || [ -x \"\$HOME/.local/bin/agy\" ] || (curl -fsSL https://antigravity.google/cli/install.sh | bash)) && " +
                "agy-bridge restart"
        val intent = Intent(ACTION_RUN_COMMAND).apply {
            setClassName(TERMUX_PACKAGE, RUN_COMMAND_SERVICE)
            putExtra(EXTRA_PATH, TERMUX_BASH)
            putExtra(EXTRA_ARGUMENTS, arrayOf("-lc", script))
            putExtra(EXTRA_WORKDIR, TERMUX_HOME)
            putExtra(EXTRA_BACKGROUND, true)
        }
        return dispatchTermuxIntent(context, intent, true, "otomatik kurulum")
    }

    private fun dispatchTermuxIntent(
        context: Context,
        intent: Intent,
        silent: Boolean,
        label: String
    ): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
            true
        } catch (_: SecurityException) {
            if (!silent) {
                Toast.makeText(
                    context,
                    "Termux arka plan izni gerekli (Termux RUN_COMMAND iznini ve allow-external-apps = true ayarını kontrol et)",
                    Toast.LENGTH_LONG
                ).show()
            }
            false
        } catch (_: Exception) {
            if (!silent) {
                Toast.makeText(
                    context,
                    "Termux arka plan servisi başlatılamadı ($label). Termux kurulu mu?",
                    Toast.LENGTH_LONG
                ).show()
            }
            false
        }
    }

    fun openTermux(context: Context) {
        val launch = context.packageManager.getLaunchIntentForPackage(TERMUX_PACKAGE)
        if (launch != null) {
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(launch)
        } else {
            Toast.makeText(context, "Termux uygulaması yüklü değil", Toast.LENGTH_SHORT).show()
        }
    }
}
