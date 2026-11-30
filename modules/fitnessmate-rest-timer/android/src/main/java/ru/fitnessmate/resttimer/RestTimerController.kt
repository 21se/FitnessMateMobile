package ru.fitnessmate.resttimer

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.os.Bundle
import java.util.Locale

internal object RestTimerController {
  const val DEADLINE_KEY = "endsAt"
  const val ACTIVE_ID = 4101
  const val COMPLETE_ID = 4102
  const val COMPLETE = "ru.fitnessmate.resttimer.COMPLETE"
  const val STOP = "ru.fitnessmate.resttimer.STOP"
  private const val ACTIVE_CHANNEL = "fitnessmate-rest-active-v1"
  private const val COMPLETE_CHANNEL = "fitnessmate-rest-complete-v1"
  const val MAX_DURATION_MS = 600_000L

  fun preferences(context: Context): SharedPreferences =
    context.getSharedPreferences("fitnessmate-rest-timer", Context.MODE_PRIVATE)

  fun deadline(context: Context): Long = preferences(context).getLong(DEADLINE_KEY, 0L)

  fun getEndsAt(context: Context): Double? =
    deadline(context).takeIf { it > System.currentTimeMillis() }?.toDouble()

  private fun manager(context: Context) = context.getSystemService(NotificationManager::class.java)

  private fun alarmIntent(context: Context, endsAt: Long = 0L) = PendingIntent.getBroadcast(
    context, ACTIVE_ID,
    Intent(context, RestTimerReceiver::class.java).setAction(COMPLETE).putExtra(DEADLINE_KEY, endsAt),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
  )

  private fun cancelAlarm(context: Context) {
    context.getSystemService(AlarmManager::class.java).cancel(alarmIntent(context))
  }

  @Synchronized
  fun start(context: Context, requestedEndsAt: Double, copy: Map<String, String>): Double {
    require(requestedEndsAt.isFinite()) { "Invalid rest deadline" }
    val now = System.currentTimeMillis()
    val endsAt = requestedEndsAt.toLong().coerceAtMost(now + MAX_DURATION_MS)
    cancelAlarm(context)
    manager(context).cancel(COMPLETE_ID)
    preferences(context).edit().apply {
      putLong(DEADLINE_KEY, endsAt)
      for (key in listOf("title", "until", "complete", "stop")) {
        putString(key, copy[key].orEmpty())
      }
    }.commit()
    configureChannels(context)
    if (endsAt <= now) {
      complete(context, endsAt)
      return endsAt.toDouble()
    }
    try {
      val intent = Intent(context, RestTimerService::class.java)
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent)
      else context.startService(intent)
      // Backup if Android terminates the process. The foreground service handles the exact deadline.
      val alarms = context.getSystemService(AlarmManager::class.java)
      if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) {
        alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endsAt, alarmIntent(context, endsAt))
      } else {
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endsAt, alarmIntent(context, endsAt))
      }
    } catch (error: Exception) {
      stop(context)
      throw error
    }
    return endsAt.toDouble()
  }

  @Synchronized
  fun stop(context: Context) {
    preferences(context).edit().remove(DEADLINE_KEY).commit()
    cancelAlarm(context)
    context.stopService(Intent(context, RestTimerService::class.java))
    manager(context).cancel(ACTIVE_ID)
    manager(context).cancel(COMPLETE_ID)
  }

  @Synchronized
  fun complete(context: Context, expectedDeadline: Long) {
    val current = deadline(context)
    if (current == 0L || current != expectedDeadline || System.currentTimeMillis() < current) return
    val copy = preferences(context)
    val title = copy.getString("complete", "Rest complete").orEmpty()
    // Claim completion before posting: stale alarms and the service callback cannot alert twice.
    preferences(context).edit().remove(DEADLINE_KEY).commit()
    cancelAlarm(context)
    context.stopService(Intent(context, RestTimerService::class.java))
    manager(context).cancel(ACTIVE_ID)
    configureChannels(context)
    val notification = builder(context, COMPLETE_CHANNEL)
      .setContentTitle(title)
      .setCategory(Notification.CATEGORY_ALARM)
      .setContentIntent(openApp(context))
      .setAutoCancel(true)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setDefaults(Notification.DEFAULT_SOUND or Notification.DEFAULT_VIBRATE)
      .setPriority(Notification.PRIORITY_HIGH)
      .setExtras(Bundle().apply { putString("fitnessmate.kind", "restTimerComplete") })
      .build()
    manager(context).notify(COMPLETE_ID, notification)
  }

  fun activeNotification(context: Context): Notification {
    configureChannels(context)
    val prefs = preferences(context)
    val endsAt = deadline(context)
    val remainingSeconds = ((endsAt - System.currentTimeMillis()).coerceAtLeast(0L) + 999L) / 1000L
    val countdown = String.format(Locale.ROOT, "%02d:%02d", remainingSeconds / 60, remainingSeconds % 60)
    val stopIntent = PendingIntent.getBroadcast(
      context, COMPLETE_ID, Intent(context, RestTimerReceiver::class.java).setAction(STOP),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    val extras = Bundle().apply {
      // Documented API 36.1 key; older Android versions safely ignore it.
      putBoolean("android.requestPromotedOngoing", true)
      putString("fitnessmate.kind", "restTimerActive")
      putLong("fitnessmate.endsAt", endsAt)
    }
    val notification = builder(context, ACTIVE_CHANNEL)
      .setContentTitle(countdown)
      .setSubText(prefs.getString("title", "Rest timer"))
      .setContentText(prefs.getString("until", ""))
      .setCategory(Notification.CATEGORY_STOPWATCH)
      .setWhen(endsAt)
      .setShowWhen(false)
      .setUsesChronometer(false)
      .setOngoing(Build.VERSION.SDK_INT >= 36)
      .setOnlyAlertOnce(true)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setContentIntent(openApp(context))
      .addAction(Notification.Action.Builder(null, prefs.getString("stop", "Stop"), stopIntent).build())
      .addExtras(extras)
    if (Build.VERSION.SDK_INT >= 36) {
      // Preserve the Live Updates chip countdown without duplicating it in the card header.
      notification.setShortCriticalText(countdown)
    }
    return notification.build()
  }

  @Synchronized
  fun refreshActiveNotification(context: Context, expectedDeadline: Long) {
    if (deadline(context) != expectedDeadline || expectedDeadline <= System.currentTimeMillis()) return
    val notifications = manager(context)
    // A periodic title update must not bring back a card the user dismissed.
    val current = notifications.activeNotifications.firstOrNull {
      it.id == ACTIVE_ID && it.tag == null
    } ?: return
    val updated = activeNotification(context)
    if (current.notification.extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() !=
      updated.extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()) {
      notifications.notify(ACTIVE_ID, updated)
    }
  }

  private fun builder(context: Context, channel: String): Notification.Builder {
    val icon = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
      .takeIf { it != 0 } ?: android.R.drawable.ic_lock_idle_alarm
    return (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, channel)
      else Notification.Builder(context)).setSmallIcon(icon).setColor(0xFF006BEB.toInt())
  }

  private fun openApp(context: Context): PendingIntent? =
    context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
      PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

  private fun configureChannels(context: Context) {
    if (Build.VERSION.SDK_INT < 26) return
    val name = preferences(context).getString("title", "Rest timer")
    val active = NotificationChannel(ACTIVE_CHANNEL, name, NotificationManager.IMPORTANCE_DEFAULT).apply {
      setSound(null, null)
      enableVibration(false)
      setShowBadge(false)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    val complete = NotificationChannel(
      COMPLETE_CHANNEL,
      preferences(context).getString("complete", "Rest complete"),
      NotificationManager.IMPORTANCE_HIGH
    ).apply {
      setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
        AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT).build())
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 250, 150, 250)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    manager(context).createNotificationChannels(listOf(active, complete))
  }
}
