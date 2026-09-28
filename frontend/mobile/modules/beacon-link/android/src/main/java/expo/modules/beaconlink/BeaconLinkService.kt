package expo.modules.beaconlink

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat

class BeaconLinkService : Service() {
  companion object {
    const val ACTION_START = "expo.modules.beaconlink.START"
    const val ACTION_STOP = "expo.modules.beaconlink.STOP"
    private const val CHANNEL = "beacon_link"
    private const val NOTIFICATION_ID = 7201
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      BeaconLinkBus.engine?.stop()
      BeaconLinkBus.engine = null
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf()
      return START_NOT_STICKY
    }
    if (!showNotification(intent?.getStringExtra("title") ?: "SilentSignal Beacon Link active")) {
      stopSelf()
      return START_NOT_STICKY
    }
    val engine = BeaconLinkBus.engine ?: BleEngine(applicationContext).also { BeaconLinkBus.engine = it }
    engine.start(intent?.getBooleanExtra("scan", true) ?: true)
    return START_STICKY
  }

  private fun showNotification(title: String): Boolean {
    val manager = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26) {
      manager.createNotificationChannel(NotificationChannel(CHANNEL, "Beacon Link", NotificationManager.IMPORTANCE_LOW))
    }
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    val content = launch?.let { PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE) }
    val notification = NotificationCompat.Builder(this, CHANNEL)
      .setContentTitle(title)
      .setContentText("Passing encrypted SOS signals to phones nearby")
      .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
      .setOngoing(true)
      .setContentIntent(content)
      .build()
    return try {
      if (Build.VERSION.SDK_INT >= 34) {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
      true
    } catch (error: Exception) {
      BeaconLinkBus.emit("onState", mapOf("state" to "error", "detail" to "foreground service refused: ${error.message}"))
      false
    }
  }

  override fun onDestroy() {
    BeaconLinkBus.engine?.stop()
    BeaconLinkBus.engine = null
    super.onDestroy()
  }
}
