package ru.fitnessmate.resttimer

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import android.os.Bundle
import android.os.Build
import android.os.SystemClock
import android.service.notification.StatusBarNotification
import android.util.Log
import android.widget.TextView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.filters.SdkSuppress
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.rule.GrantPermissionRule
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

class RestTimerTestActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContentView(TextView(this).apply { text = "FitnessMate isolated notification test" })
  }
}

/** Exercises the real Android notification manager without loading the FitnessMate app or its DB. */
@RunWith(AndroidJUnit4::class)
@SdkSuppress(minSdkVersion = 33)
class RestTimerDeviceTest {
  @get:Rule
  val notificationPermission: GrantPermissionRule =
    GrantPermissionRule.grant(Manifest.permission.POST_NOTIFICATIONS)

  private lateinit var context: Context
  private lateinit var notifications: NotificationManager
  private val copy = mapOf(
    "title" to "Synthetic rest timer",
    "until" to "Two second isolated test",
    "complete" to "Synthetic rest complete",
    "stop" to "Stop synthetic rest"
  )

  @Before
  fun setUp() {
    context = InstrumentationRegistry.getInstrumentation().targetContext
    // The library test APK instruments itself; never run this against the user's application.
    assertNotEquals("ru.fitnessmate.mobile", context.packageName)
    assertTrue("Expected isolated library test application", context.packageName.endsWith(".test"))
    notifications = context.getSystemService(NotificationManager::class.java)
    RestTimerController.stop(context)
    assertTrue("POST_NOTIFICATIONS must be granted to the test APK", notifications.areNotificationsEnabled())
  }

  @After
  fun tearDown() {
    if (::context.isInitialized && context.packageName != "ru.fitnessmate.mobile") {
      RestTimerController.stop(context)
      RestTimerController.preferences(context).edit().clear().commit()
    }
  }

  @Test
  fun nativeCountdownCompletesAndNotificationStopCancelsWithoutJavaScript() {
    ActivityScenario.launch(RestTimerTestActivity::class.java).use { scenario ->
      var deadline = 0L
      scenario.onActivity { activity ->
        deadline = System.currentTimeMillis() + 2_000L
        RestTimerController.start(activity, deadline.toDouble(), copy)
      }

      val active = awaitNotification(RestTimerController.ACTIVE_ID).notification
      assertEquals(deadline, active.`when`)
      assertTrue(active.extras.getBoolean(Notification.EXTRA_SHOW_CHRONOMETER))
      assertTrue(active.extras.getBoolean(Notification.EXTRA_CHRONOMETER_COUNT_DOWN))
      assertTrue(active.extras.getBoolean("android.requestPromotedOngoing"))
      if (Build.VERSION.SDK_INT >= 36) {
        assertTrue(active.flags and Notification.FLAG_ONGOING_EVENT != 0)
        Log.i(
          "FitnessMateRestTimerTest",
          "canPostPromoted=${notifications.canPostPromotedNotifications()} " +
            "promoted=${active.flags and Notification.FLAG_PROMOTED_ONGOING != 0}"
        )
      InstrumentationRegistry.getInstrumentation().sendStatus(2, Bundle().apply {
        putString("stream", "Live Updates: allowed=${notifications.canPostPromotedNotifications()}, " +
          "promoted=${active.flags and Notification.FLAG_PROMOTED_ONGOING != 0}\n")
      })
        assertTrue("Active countdown has promotable characteristics", active.hasPromotableCharacteristics())
      }
      assertEquals(deadline, active.extras.getLong("fitnessmate.endsAt"))
      assertEquals(Notification.VISIBILITY_PUBLIC, active.visibility)
      assertEquals(Notification.CATEGORY_STOPWATCH, active.category)

      val complete = awaitNotification(RestTimerController.COMPLETE_ID, 6_000L).notification
      assertEquals("restTimerComplete", complete.extras.getString("fitnessmate.kind"))
      assertEquals("Synthetic rest complete", complete.extras.getCharSequence(Notification.EXTRA_TITLE))
      assertEquals(0L, RestTimerController.deadline(context))
      assertNull(RestTimerController.getEndsAt(context))
      awaitCondition("active notification removed after completion") {
        notifications.activeNotifications.none { it.id == RestTimerController.ACTIVE_ID }
      }
      val completionChannel = notifications.getNotificationChannel(complete.channelId)
      assertEquals(NotificationManager.IMPORTANCE_HIGH, completionChannel.importance)
      assertNotNull(completionChannel.sound)
      assertTrue(completionChannel.shouldVibrate())

      scenario.onActivity { activity ->
        RestTimerController.start(activity, (System.currentTimeMillis() + 30_000L).toDouble(), copy)
      }
      val replacement = awaitNotification(RestTimerController.ACTIVE_ID).notification
      // Exercise the actual system notification action and BroadcastReceiver, not a test shortcut.
      replacement.actions.single().actionIntent.send()
      awaitCondition("notification Stop cancels the native timer and both notification IDs") {
        RestTimerController.deadline(context) == 0L &&
          notifications.activeNotifications.none {
            it.id == RestTimerController.ACTIVE_ID || it.id == RestTimerController.COMPLETE_ID
          }
      }
      assertNull(RestTimerController.getEndsAt(context))
    }
  }

  private fun awaitNotification(id: Int, timeoutMs: Long = 2_000L): StatusBarNotification {
    awaitCondition("notification $id posted", timeoutMs) {
      notifications.activeNotifications.any { it.id == id }
    }
    return notifications.activeNotifications.first { it.id == id }
  }

  private fun awaitCondition(message: String, timeoutMs: Long = 2_000L, condition: () -> Boolean) {
    val until = SystemClock.elapsedRealtime() + timeoutMs
    while (SystemClock.elapsedRealtime() < until) {
      if (condition()) return
      SystemClock.sleep(25L)
    }
    assertTrue(message, condition())
  }
}
