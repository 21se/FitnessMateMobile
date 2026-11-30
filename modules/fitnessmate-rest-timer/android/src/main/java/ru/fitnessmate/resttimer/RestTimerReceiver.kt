package ru.fitnessmate.resttimer

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class RestTimerReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      RestTimerController.STOP -> RestTimerController.stop(context)
      RestTimerController.COMPLETE -> RestTimerController.complete(
        context, intent.getLongExtra(RestTimerController.DEADLINE_KEY, 0L)
      )
    }
  }
}
