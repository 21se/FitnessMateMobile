package ru.fitnessmate.resttimer

import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.app.NotificationManager
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class FitnessMateRestTimerModule : Module() {
  private var listeningContext: Context? = null
  private val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
    if (key == RestTimerController.DEADLINE_KEY) {
      listeningContext?.let { context ->
        sendEvent("onDeadlineChanged", mapOf("endsAt" to RestTimerController.getEndsAt(context)))
      }
    }
  }

  private fun context(): Context {
    val context = requireNotNull(appContext.reactContext).applicationContext
    if (listeningContext == null) {
      listeningContext = context
      RestTimerController.preferences(context).registerOnSharedPreferenceChangeListener(listener)
    }
    return context
  }

  override fun definition() = ModuleDefinition {
    Name("FitnessMateRestTimer")
    Events("onDeadlineChanged")

    AsyncFunction("start") { endsAt: Double, copy: Map<String, String> ->
      RestTimerController.start(context(), endsAt, copy)
    }
    AsyncFunction("stop") { RestTimerController.stop(context()) }
    AsyncFunction("getEndsAt") { RestTimerController.getEndsAt(context()) }
    AsyncFunction("getPresentationState") {
      val context = context()
      mapOf(
        "supported" to (Build.VERSION.SDK_INT >= 36),
        "enabled" to (Build.VERSION.SDK_INT >= 36 &&
          context.getSystemService(NotificationManager::class.java).canPostPromotedNotifications())
      )
    }
    AsyncFunction("openLiveUpdatesSettings") {
      val context = context()
      val actions = mutableListOf<String>()
      if (Build.VERSION.SDK_INT >= 36) {
        actions.add(Settings.ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS)
        actions.add("android.settings.MANAGE_APP_PROMOTED_NOTIFICATIONS")
      }
      actions.add(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
      val opened = actions.any { action ->
        try {
          context.startActivity(Intent(action).apply {
            putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          })
          true
        } catch (_: android.content.ActivityNotFoundException) {
          false
        } catch (_: SecurityException) {
          false
        }
      }
      check(opened) { "Notification settings are unavailable" }
    }

    OnDestroy {
      listeningContext?.let {
        RestTimerController.preferences(it).unregisterOnSharedPreferenceChangeListener(listener)
      }
      listeningContext = null
    }
  }
}
