package expo.modules.beaconlink

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Base64
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BeaconLinkModule : Module() {
  private val context get() = requireNotNull(appContext.reactContext)

  private fun hasBluetoothPermissions(): Boolean {
    if (Build.VERSION.SDK_INT < 31) return true
    return listOf(Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_ADVERTISE).all {
      ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED
    }
  }

  override fun definition() = ModuleDefinition {
    Name("BeaconLink")
    Events("onEnvelope", "onNearby", "onServed", "onState")

    OnCreate {
      BeaconLinkBus.listener = { name, body -> sendEvent(name, body) }
    }

    OnDestroy {
      BeaconLinkBus.listener = null
    }

    Function("isSupported") {
      BleEngine.isSupported(context)
    }

    AsyncFunction("start") { options: Map<String, Any?> ->
      check(hasBluetoothPermissions()) { "Bluetooth permissions are not granted" }
      val intent = Intent(context, BeaconLinkService::class.java).apply {
        action = BeaconLinkService.ACTION_START
        putExtra("scan", options["scan"] as? Boolean ?: true)
        putExtra("title", options["notificationTitle"] as? String ?: "SilentSignal Beacon Link active")
      }
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
      Unit
    }

    AsyncFunction("stop") {
      context.startService(Intent(context, BeaconLinkService::class.java).apply { action = BeaconLinkService.ACTION_STOP })
      Unit
    }

    AsyncFunction("serve") { envelopeBase64: String?, hashHex: String? ->
      BeaconLinkBus.serve(envelopeBase64?.let { Base64.decode(it, Base64.NO_WRAP) }, hashHex)
    }

    Function("forget") { hashHex: String ->
      BeaconLinkBus.seen.remove(hashHex)
      Unit
    }
  }
}
