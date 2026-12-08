package com.agyremote.app

import android.content.Context
import android.content.Intent
import android.os.Build
import android.widget.Toast

object TermuxBridge {
    private const val TERMUX_PACKAGE = "com.termux"
    private const val RUN_COMMAND_SERVICE = "com.termux.app.RunCommandService"
    private const val ACTION_RUN_COMMAND = "com.termux.RUN_COMMAND"
    private const val EXTRA_PATH = "com.termux.RUN_COMMAND_PATH"
    private const val EXTRA_ARGUMENTS = "com.termux.RUN_COMMAND_ARGUMENTS"
    private const val EXTRA_WORKDIR = "com.termux.RUN_COMMAND_WORKDIR"
    private const val EXTRA_BACKGROUND = "com.termux.RUN_COMMAND_BACKGROUND"

    private const val BRIDGE_BIN = "/data/data/com.termux/files/usr/bin/agy-bridge"
    private const val TERMUX_HOME = "/data/data/com.termux/files/home"

    fun runBridgeAction(context: Context, action: String): Boolean {
        val intent = Intent(ACTION_RUN_COMMAND).apply {
            setClassName(TERMUX_PACKAGE, RUN_COMMAND_SERVICE)
            putExtra(EXTRA_PATH, BRIDGE_BIN)
            putExtra(EXTRA_ARGUMENTS, arrayOf(action))
            putExtra(EXTRA_WORKDIR, TERMUX_HOME)
            putExtra(EXTRA_BACKGROUND, true)
        }
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
            true
        } catch (sec: SecurityException) {
            Toast.makeText(
                context,
                "Termux izni gerekli: ~/.termux/termux.properties -> allow-external-apps = true",
                Toast.LENGTH_LONG
            ).show()
            openTermux(context)
            false
        } catch (ex: Exception) {
            Toast.makeText(
                context,
                "Termux bulunamadı veya köprü kurulu değil: agy-bridge $action",
                Toast.LENGTH_LONG
            ).show()
            openTermux(context)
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
