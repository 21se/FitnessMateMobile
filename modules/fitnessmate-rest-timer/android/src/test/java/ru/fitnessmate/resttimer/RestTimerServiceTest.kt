package ru.fitnessmate.resttimer

import android.Manifest
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.os.Looper
import java.time.Duration
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.LooperMode
import org.robolectric.shadows.ShadowAlarmManager
import org.robolectric.shadows.ShadowPowerManager
import org.robolectric.shadows.ShadowSystem

@RunWith(RobolectricTestRunner::class)
// Handler uptime and the controller's wall-clock deadline must use the same virtual clock.
@Config(sdk = [35], instrumentedPackages = ["ru.fitnessmate.resttimer"])
@LooperMode(LooperMode.Mode.PAUSED)
class RestTimerServiceTest {
  private lateinit var context: Application
  private lateinit var notifications: NotificationManager
  private val copy = mapOf(
    "title" to "Synthetic rest timer",
    "until" to "Rest until 12:00",
    "complete" to "Synthetic rest complete",
    "stop" to "Stop rest"
  )

  @Before
  fun setUp() {
    context = RuntimeEnvironment.getApplication()
    notifications = context.getSystemService(NotificationManager::class.java)
    shadowOf(context).grantPermissions(Manifest.permission.POST_NOTIFICATIONS, Manifest.permission.WAKE_LOCK)
    ShadowAlarmManager.setCanScheduleExactAlarms(false)
    // Disable the backup alarm so only the foreground service's Handler can complete these tests.
    ShadowAlarmManager.setAutoSchedule(false)
    RestTimerController.preferences(context).edit().clear().commit()
    notifications.cancelAll()
  }

  @Test
  fun handlerCompletesAtTheDeadlineWithoutRelyingOnJavaScriptOrTheBackupAlarm() {
    val deadline = ShadowSystem.currentTimeMillis() + 3_000L
    RestTimerController.start(context, deadline.toDouble(), copy)
    val controller = Robolectric.buildService(RestTimerService::class.java).create()
    val service = controller.get()
    var destroyed = false

    try {
      val result = service.onStartCommand(Intent(context, RestTimerService::class.java), 0, 1)
      val wakeLock = ShadowPowerManager.getLatestWakeLock()
      assertEquals(Service.START_STICKY, result)
      assertEquals(RestTimerController.ACTIVE_ID, shadowOf(service).lastForegroundNotificationId)
      assertEquals(deadline, shadowOf(service).lastForegroundNotification.`when`)
      assertEquals("00:03", shadowOf(service).lastForegroundNotification.extras
        .getCharSequence(Notification.EXTRA_TITLE))
      assertNotNull(wakeLock)
      assertTrue(wakeLock.isHeld)

      shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(2_999))
      assertEquals(deadline, RestTimerController.deadline(context))
      assertNull(shadowOf(notifications).getNotification(RestTimerController.COMPLETE_ID))

      shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(1))
      assertEquals(0L, RestTimerController.deadline(context))
      assertNotNull(shadowOf(notifications).getNotification(RestTimerController.COMPLETE_ID))

      controller.destroy()
      destroyed = true
      assertFalse(wakeLock.isHeld)
      assertTrue(shadowOf(service).isForegroundStopped)
      assertNull(shadowOf(notifications).getNotification(RestTimerController.ACTIVE_ID))
    } finally {
      if (!destroyed) controller.destroy()
    }
  }

  @Test
  fun handlerUpdatesTheVisibleTitleEachSecondWithoutRestoringADismissedCard() {
    val deadline = ShadowSystem.currentTimeMillis() + 4_000L
    RestTimerController.start(context, deadline.toDouble(), copy)
    val controller = Robolectric.buildService(RestTimerService::class.java).create()
    val service = controller.get()

    try {
      service.onStartCommand(Intent(context, RestTimerService::class.java), 0, 1)
      // Model the platform's initial foreground notification registration in the host harness.
      notifications.notify(RestTimerController.ACTIVE_ID, shadowOf(service).lastForegroundNotification)
      shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))

      val updated = shadowOf(notifications).getNotification(RestTimerController.ACTIVE_ID)
      assertEquals("00:03", updated.extras.getCharSequence(Notification.EXTRA_TITLE))
      assertEquals("Synthetic rest timer", updated.extras.getCharSequence(Notification.EXTRA_SUB_TEXT))
      assertEquals(deadline, RestTimerController.deadline(context))
      assertTrue(updated.flags and Notification.FLAG_ONLY_ALERT_ONCE != 0)

      notifications.cancel(RestTimerController.ACTIVE_ID)
      shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))

      assertNull(shadowOf(notifications).getNotification(RestTimerController.ACTIVE_ID))
      assertEquals(deadline, RestTimerController.deadline(context))

      shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(2))

      assertNotNull(shadowOf(notifications).getNotification(RestTimerController.COMPLETE_ID))
      assertEquals(0L, RestTimerController.deadline(context))
    } finally {
      controller.destroy()
    }
  }

  @Test
  fun destroyingTheServiceReleasesItsWakeLockAndRemovesPendingCompletionCallbacks() {
    val deadline = ShadowSystem.currentTimeMillis() + 3_000L
    RestTimerController.start(context, deadline.toDouble(), copy)
    val controller = Robolectric.buildService(RestTimerService::class.java).create()
    val service = controller.get()
    service.onStartCommand(Intent(context, RestTimerService::class.java), 0, 1)
    shadowOf(Looper.getMainLooper()).idle()
    val wakeLock = ShadowPowerManager.getLatestWakeLock()
    assertTrue(wakeLock.isHeld)

    controller.destroy()

    assertFalse(wakeLock.isHeld)
    assertTrue(shadowOf(service).isForegroundStopped)
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(4))
    assertEquals(deadline, RestTimerController.deadline(context))
    assertNull(shadowOf(notifications).getNotification(RestTimerController.COMPLETE_ID))
  }

  @Test
  fun aServiceWithoutAnActiveTimerStopsInsteadOfHoldingAWakeLockOrRestarting() {
    val controller = Robolectric.buildService(RestTimerService::class.java).create()
    val service = controller.get()

    try {
      val result = service.onStartCommand(null, 0, 1)

      assertEquals(Service.START_NOT_STICKY, result)
      assertTrue(shadowOf(service).isStoppedBySelf)
      assertNull(shadowOf(service).lastForegroundNotification)
      assertNull(ShadowPowerManager.getLatestWakeLock())
    } finally {
      controller.destroy()
    }
  }
}
