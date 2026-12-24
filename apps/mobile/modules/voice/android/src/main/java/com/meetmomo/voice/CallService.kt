package com.meetmomo.voice

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

// Keeps the microphone while the phone is locked or another app is open, and says so in a notification that can hang
// up (MOMO-US-612). It runs during a call and at no other time.
class CallService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == HANG_UP) {
      hangUp?.invoke()
      stopSelf()
      return START_NOT_STICKY
    }
    try {
      startForeground(1, notification(intent), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
    } catch (error: Exception) {
      // Android refuses when the app is no longer in front.
      hangUp?.invoke()
      stopSelf()
      return START_NOT_STICKY
    }
    // Android ends the whole app when a service that was asked for stops before it got here, so a call that was over
    // by then is ended here.
    running = true
    if (hangUp == null) stopSelf()
    // Never comes back by itself: that would be a microphone nobody turned on.
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    running = false
    super.onDestroy()
  }

  // Swiped away from the list of open apps.
  override fun onTaskRemoved(rootIntent: Intent?) {
    hangUp?.invoke()
    stopSelf()
  }

  private fun notification(intent: Intent?): Notification {
    val title = intent?.getStringExtra("title") ?: ""
    getSystemService(NotificationManager::class.java)
      .createNotificationChannel(NotificationChannel(CHANNEL, title, NotificationManager.IMPORTANCE_LOW))
    val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    val open = packageManager.getLaunchIntentForPackage(packageName)
      ?.let { PendingIntent.getActivity(this, 0, it, flags) }
    val end = PendingIntent.getService(this, 1, Intent(this, CallService::class.java).setAction(HANG_UP), flags)
    return NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(R.drawable.momo_call)
      .setContentTitle(title)
      .setContentText(intent?.getStringExtra("text"))
      .setContentIntent(open)
      .setOngoing(true)
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .addAction(0, intent?.getStringExtra("hangUp"), end)
      .build()
  }

  companion object {
    private const val CHANNEL = "call"
    private const val HANG_UP = "com.meetmomo.voice.HANG_UP"

    // Both sides live in the same process.
    @Volatile private var hangUp: (() -> Unit)? = null
    @Volatile private var running = false

    fun start(context: Context, shown: Shown, onHangUp: () -> Unit) {
      hangUp = onHangUp
      ContextCompat.startForegroundService(
        context,
        Intent(context, CallService::class.java)
          .putExtra("title", shown.title)
          .putExtra("text", shown.text)
          .putExtra("hangUp", shown.hangUp)
      )
    }

    fun stop(context: Context) {
      hangUp = null
      if (running) context.stopService(Intent(context, CallService::class.java))
    }
  }
}
