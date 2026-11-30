package ru.fitnessmate.resttimer

import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager

class RestTimerService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private var wakeLock: PowerManager.WakeLock? = null
  private val tick = object : Runnable {
    override fun run() {
      val endsAt = RestTimerController.deadline(this@RestTimerService)
      if (endsAt == 0L) {
        stopSelf()
      } else {
        val remaining = endsAt - System.currentTimeMillis()
        if (remaining <= 0) RestTimerController.complete(this@RestTimerService, endsAt)
        else {
          RestTimerController.refreshActiveNotification(this@RestTimerService, endsAt)
          handler.postDelayed(this, minOf(remaining, 1000L))
        }
      }
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val endsAt = RestTimerController.deadline(this)
    if (endsAt == 0L) {
      stopSelf()
      return START_NOT_STICKY
    }
    val notification = RestTimerController.activeNotification(this)
    if (Build.VERSION.SDK_INT >= 34) {
      startForeground(RestTimerController.ACTIVE_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else startForeground(RestTimerController.ACTIVE_ID, notification)
    handler.removeCallbacks(tick)
    releaseWakeLock()
    val duration = (endsAt - System.currentTimeMillis()).coerceIn(1L, RestTimerController.MAX_DURATION_MS)
    wakeLock = getSystemService(PowerManager::class.java)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "FitnessMate:RestTimer").apply {
        setReferenceCounted(false)
        acquire(duration + 5_000L)
      }
    handler.post(tick)
    return START_STICKY
  }

  override fun onDestroy() {
    handler.removeCallbacks(tick)
    releaseWakeLock()
    stopForeground(STOP_FOREGROUND_REMOVE)
    super.onDestroy()
  }

  private fun releaseWakeLock() {
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
  }

  override fun onBind(intent: Intent?): IBinder? = null
}
