package ru.fitnessmate.resttimer

import android.Manifest
import android.app.AlarmManager
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import java.time.Duration
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.LooperMode
import org.robolectric.shadows.ShadowAlarmManager
import org.robolectric.shadows.ShadowSystem
import org.robolectric.shadows.ShadowSystemClock

@RunWith(RobolectricTestRunner::class)
// Instrument the app package so wall-clock deadlines advance with Robolectric's virtual clock.
@Config(sdk = [35], instrumentedPackages = ["ru.fitnessmate.resttimer"])
@LooperMode(LooperMode.Mode.PAUSED)
class RestTimerControllerTest {
  private lateinit var context: Application
  private lateinit var notifications: NotificationManager
  private lateinit var alarms: AlarmManager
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
    alarms = context.getSystemService(AlarmManager::class.java)
    shadowOf(context).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
    ShadowAlarmManager.setCanScheduleExactAlarms(false)
    ShadowAlarmManager.setAutoSchedule(false)
    RestTimerController.preferences(context).edit().clear().commit()
    notifications.cancelAll()
  }

  @Test
  fun activeNotificationProvidesNativeCountdownAndPublicPromotedContentWithoutBlockingDismissalOnAndroid15() {
    val deadline = ShadowSystem.currentTimeMillis() + 30_000L
    RestTimerController.start(context, deadline.toDouble(), copy)

    val notification = RestTimerController.activeNotification(context)

    assertEquals(deadline, notification.`when`)
    assertTrue(notification.extras.getBoolean(Notification.EXTRA_SHOW_WHEN))
    assertTrue(notification.extras.getBoolean(Notification.EXTRA_SHOW_CHRONOMETER))
    assertTrue(notification.extras.getBoolean(Notification.EXTRA_CHRONOMETER_COUNT_DOWN))
    assertFalse(notification.flags and Notification.FLAG_ONGOING_EVENT != 0)
    assertEquals(Notification.VISIBILITY_PUBLIC, notification.visibility)
    assertEquals(Notification.CATEGORY_STOPWATCH, notification.category)
    assertTrue(notification.extras.getBoolean("android.requestPromotedOngoing"))
    assertEquals(deadline, notification.extras.getLong("fitnessmate.endsAt"))
    assertEquals("restTimerActive", notification.extras.getString("fitnessmate.kind"))
    assertEquals("Synthetic rest timer", notification.extras.getCharSequence(Notification.EXTRA_TITLE))
    assertEquals("Stop rest", notification.actions.single().title)
    assertEquals(RestTimerController.STOP, shadowOf(notification.actions.single().actionIntent).savedIntent.action)
  }

  @Test
  fun activeAndCompletionHaveSeparateIdsAndSilentVersusAudiblePublicChannels() {
    val deadline = ShadowSystem.currentTimeMillis() + 1_000L
    RestTimerController.start(context, deadline.toDouble(), copy)
    val active = RestTimerController.activeNotification(context)
    notifications.notify(RestTimerController.ACTIVE_ID, active)
    val activeChannel = notifications.getNotificationChannel(active.channelId)

    assertEquals(NotificationManager.IMPORTANCE_DEFAULT, activeChannel.importance)
    assertNull(activeChannel.sound)
    assertFalse(activeChannel.shouldVibrate())
    assertEquals(Notification.VISIBILITY_PUBLIC, activeChannel.lockscreenVisibility)

    ShadowSystemClock.advanceBy(Duration.ofSeconds(1))
    RestTimerController.complete(context, deadline)
    val complete = shadowOf(notifications).getNotification(RestTimerController.COMPLETE_ID)

    assertNotNull(complete)
    assertNull(shadowOf(notifications).getNotification(RestTimerController.ACTIVE_ID))
    assertNotEquals(RestTimerController.ACTIVE_ID, RestTimerController.COMPLETE_ID)
    assertNotEquals(active.channelId, complete.channelId)
    val completeChannel = notifications.getNotificationChannel(complete.channelId)
    assertEquals(NotificationManager.IMPORTANCE_HIGH, completeChannel.importance)
    assertNotNull(completeChannel.sound)
    assertTrue(completeChannel.shouldVibrate())
    assertEquals(Notification.VISIBILITY_PUBLIC, completeChannel.lockscreenVisibility)
    assertEquals(Notification.CATEGORY_ALARM, complete.category)
    assertEquals(Notification.VISIBILITY_PUBLIC, complete.visibility)
    assertTrue(complete.flags and Notification.FLAG_AUTO_CANCEL != 0)
    assertEquals("restTimerComplete", complete.extras.getString("fitnessmate.kind"))
  }

  @Test
  fun stoppingClearsThePersistedDeadlineCancelsTheBackupAlarmAndRemovesBothNotifications() {
    val deadline = ShadowSystem.currentTimeMillis() + 60_000L
    RestTimerController.start(context, deadline.toDouble(), copy)
    val scheduled = shadowOf(alarms).scheduledAlarms.single()
    assertEquals(AlarmManager.RTC_WAKEUP, scheduled.getType())
    assertEquals(deadline, scheduled.triggerAtMs)
    assertTrue(scheduled.isAllowWhileIdle)
    val active = RestTimerController.activeNotification(context)
    notifications.notify(RestTimerController.ACTIVE_ID, active)
    notifications.notify(RestTimerController.COMPLETE_ID, active)

    RestTimerController.stop(context)

    assertEquals(0L, RestTimerController.deadline(context))
    assertNull(RestTimerController.getEndsAt(context))
    assertTrue(shadowOf(alarms).scheduledAlarms.isEmpty())
    assertTrue(shadowOf(notifications).allNotifications.isEmpty())
    assertEquals(RestTimerService::class.java.name, shadowOf(context).nextStoppedService.component?.className)
  }

  @Test
  fun staleDeadlineCannotCompleteAReplacementEvenAfterBothDeadlinesHavePassed() {
    val oldDeadline = ShadowSystem.currentTimeMillis() + 1_000L
    val replacementDeadline = ShadowSystem.currentTimeMillis() + 5_000L
    RestTimerController.start(context, oldDeadline.toDouble(), copy)
    RestTimerController.start(context, replacementDeadline.toDouble(), copy)
    assertEquals(1, shadowOf(alarms).scheduledAlarms.size)

    ShadowSystemClock.advanceBy(Duration.ofSeconds(6))
    RestTimerController.complete(context, oldDeadline)

    assertEquals(replacementDeadline, RestTimerController.deadline(context))
    assertNull(shadowOf(notifications).getNotification(RestTimerController.COMPLETE_ID))
    RestTimerController.complete(context, replacementDeadline)
    assertEquals(0L, RestTimerController.deadline(context))
    assertNotNull(shadowOf(notifications).getNotification(RestTimerController.COMPLETE_ID))
  }

  @Test
  fun completionDoesNotRunEarlyAndCannotAlertTwiceAfterItsNotificationIsDismissed() {
    val deadline = ShadowSystem.currentTimeMillis() + 1_000L
    RestTimerController.start(context, deadline.toDouble(), copy)
    RestTimerController.complete(context, deadline)
    assertEquals(deadline, RestTimerController.deadline(context))
    assertNull(shadowOf(notifications).getNotification(RestTimerController.COMPLETE_ID))

    ShadowSystemClock.advanceBy(Duration.ofSeconds(1))
    RestTimerController.complete(context, deadline)
    assertNotNull(shadowOf(notifications).getNotification(RestTimerController.COMPLETE_ID))
    assertTrue(shadowOf(alarms).scheduledAlarms.isEmpty())
    notifications.cancel(RestTimerController.COMPLETE_ID)
    RestTimerController.complete(context, deadline)

    assertNull(shadowOf(notifications).getNotification(RestTimerController.COMPLETE_ID))
    assertEquals(0L, RestTimerController.deadline(context))
  }

  @Test
  fun anAlreadyExpiredStartCompletesImmediatelyWithoutSchedulingAServiceOrAlarm() {
    val deadline = ShadowSystem.currentTimeMillis() - 1L

    RestTimerController.start(context, deadline.toDouble(), copy)

    assertEquals(0L, RestTimerController.deadline(context))
    assertNull(shadowOf(context).nextStartedService)
    assertTrue(shadowOf(alarms).scheduledAlarms.isEmpty())
    assertNotNull(shadowOf(notifications).getNotification(RestTimerController.COMPLETE_ID))
  }
}
