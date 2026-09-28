package expo.modules.beaconlink

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattServer
import android.bluetooth.BluetoothGattServerCallback
import android.bluetooth.BluetoothGattService
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.AdvertiseCallback
import android.bluetooth.le.AdvertiseData
import android.bluetooth.le.AdvertiseSettings
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import android.util.Base64
import java.util.ArrayDeque
import java.util.UUID

@SuppressLint("MissingPermission")
class BleEngine(private val context: Context) {
  companion object {
    val SERVICE_UUID: UUID = UUID.fromString("5e1e0000-5157-4c2b-9c1a-6b3e6e0a51a1")
    val PACKET_UUID: UUID = UUID.fromString("5e1e0001-5157-4c2b-9c1a-6b3e6e0a51a1")
    private const val PRESENCE = "00000000"
    private const val SEEN_TTL_MS = 30 * 60 * 1000L
    private const val READ_TIMEOUT_MS = 10_000L

    fun isSupported(context: Context): Boolean {
      val manager = context.getSystemService(BluetoothManager::class.java)
      return manager?.adapter != null && context.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)
    }

    fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it) }

    fun unhex(value: String): ByteArray = ByteArray(value.length / 2) { i -> value.substring(i * 2, i * 2 + 2).toInt(16).toByte() }
  }

  private val manager = context.getSystemService(BluetoothManager::class.java)
  private val handler = Handler(Looper.getMainLooper())
  private val parcelUuid = ParcelUuid(SERVICE_UUID)
  private var gattServer: BluetoothGattServer? = null
  @Volatile private var advertising: AdvertiseCallback? = null
  private var scanning: ScanCallback? = null
  private val reads = ArrayDeque<Triple<BluetoothDevice, String, Int>>()
  private var current: BluetoothGatt? = null

  fun start(scan: Boolean) {
    val adapter = manager?.adapter
    if (adapter == null || !adapter.isEnabled) {
      BeaconLinkBus.emit("onState", mapOf("state" to "error", "detail" to "Bluetooth is off"))
      return
    }
    openServer()
    refreshAdvertising()
    if (scan) startScan()
    BeaconLinkBus.emit("onState", mapOf("state" to "running"))
  }

  fun stop() {
    handler.removeCallbacksAndMessages(null)
    advertising?.let { manager?.adapter?.bluetoothLeAdvertiser?.stopAdvertising(it) }
    advertising = null
    scanning?.let { manager?.adapter?.bluetoothLeScanner?.stopScan(it) }
    scanning = null
    current?.disconnect()
    current?.close()
    current = null
    reads.clear()
    gattServer?.close()
    gattServer = null
    BeaconLinkBus.emit("onState", mapOf("state" to "stopped"))
  }

  private fun openServer() {
    if (gattServer != null) return
    val server = manager?.openGattServer(context, serverCallback) ?: return
    val service = BluetoothGattService(SERVICE_UUID, BluetoothGattService.SERVICE_TYPE_PRIMARY)
    service.addCharacteristic(
      BluetoothGattCharacteristic(PACKET_UUID, BluetoothGattCharacteristic.PROPERTY_READ, BluetoothGattCharacteristic.PERMISSION_READ),
    )
    server.addService(service)
    gattServer = server
  }

  private val serverCallback = object : BluetoothGattServerCallback() {
    override fun onCharacteristicReadRequest(device: BluetoothDevice, requestId: Int, offset: Int, characteristic: BluetoothGattCharacteristic) {
      val value = BeaconLinkBus.served ?: ByteArray(0)
      if (characteristic.uuid != PACKET_UUID || offset > value.size) {
        gattServer?.sendResponse(device, requestId, BluetoothGatt.GATT_INVALID_OFFSET, offset, null)
        return
      }
      gattServer?.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, offset, value.copyOfRange(offset, value.size))
      if (offset == 0 && value.isNotEmpty()) BeaconLinkBus.emit("onServed", mapOf("hash" to (BeaconLinkBus.servedHash ?: "")))
    }
  }

  fun refreshAdvertising() {
    val advertiser = manager?.adapter?.bluetoothLeAdvertiser ?: return
    advertising?.let { advertiser.stopAdvertising(it) }
    val hash = unhex(BeaconLinkBus.servedHash ?: PRESENCE)
    val settings = AdvertiseSettings.Builder()
      .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
      .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH)
      .setConnectable(true)
      .setTimeout(0)
      .build()
    val data = AdvertiseData.Builder()
      .setIncludeDeviceName(false)
      .setIncludeTxPowerLevel(false)
      .addServiceData(parcelUuid, hash)
      .build()
    val callback = object : AdvertiseCallback() {
      override fun onStartFailure(errorCode: Int) {
        BeaconLinkBus.emit("onState", mapOf("state" to "error", "detail" to "advertise failed $errorCode"))
      }
    }
    advertising = callback
    advertiser.startAdvertising(settings, data, callback)
  }

  private fun startScan() {
    if (scanning != null) return
    val scanner = manager?.adapter?.bluetoothLeScanner ?: return
    val filter = ScanFilter.Builder().setServiceData(parcelUuid, ByteArray(0), ByteArray(0)).build()
    val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
    val callback = object : ScanCallback() {
      override fun onScanResult(callbackType: Int, result: ScanResult) = onResult(result)
      override fun onBatchScanResults(results: MutableList<ScanResult>) = results.forEach { onResult(it) }
      override fun onScanFailed(errorCode: Int) {
        BeaconLinkBus.emit("onState", mapOf("state" to "error", "detail" to "scan failed $errorCode"))
      }
    }
    scanning = callback
    scanner.startScan(listOf(filter), settings, callback)
  }

  private fun onResult(result: ScanResult) {
    val data = result.scanRecord?.getServiceData(parcelUuid) ?: return
    if (data.size < 4) return
    val hash = hex(data.copyOf(4))
    BeaconLinkBus.emit("onNearby", mapOf("key" to Integer.toHexString(result.device.address.hashCode()), "rssi" to result.rssi, "hash" to hash))
    if (hash == PRESENCE || hash == BeaconLinkBus.servedHash) return
    val now = System.currentTimeMillis()
    val last = BeaconLinkBus.seen[hash]
    if (last != null && now - last < SEEN_TTL_MS) return
    BeaconLinkBus.seen[hash] = now
    handler.post {
      reads.add(Triple(result.device, hash, result.rssi))
      if (current == null) readNext()
    }
  }

  private fun readNext() {
    val (device, hash, rssi) = reads.pollFirst() ?: return
    val callback = object : BluetoothGattCallback() {
      override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
        if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
          gatt.requestMtu(517)
        } else if (newState == BluetoothProfile.STATE_DISCONNECTED || status != BluetoothGatt.GATT_SUCCESS) {
          finish(gatt)
        }
      }

      override fun onMtuChanged(gatt: BluetoothGatt, mtu: Int, status: Int) {
        gatt.discoverServices()
      }

      override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
        val characteristic = gatt.getService(SERVICE_UUID)?.getCharacteristic(PACKET_UUID)
        if (status != BluetoothGatt.GATT_SUCCESS || characteristic == null || !gatt.readCharacteristic(characteristic)) {
          BeaconLinkBus.seen.remove(hash)
          gatt.disconnect()
        }
      }

      override fun onCharacteristicRead(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, value: ByteArray, status: Int) {
        deliver(gatt, value, status)
      }

      @Deprecated("Deprecated in Java")
      override fun onCharacteristicRead(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, status: Int) {
        if (Build.VERSION.SDK_INT < 33) deliver(gatt, characteristic.value ?: ByteArray(0), status)
      }

      private fun deliver(gatt: BluetoothGatt, value: ByteArray, status: Int) {
        if (status == BluetoothGatt.GATT_SUCCESS && value.isNotEmpty()) {
          BeaconLinkBus.emit("onEnvelope", mapOf("envelopeBase64" to Base64.encodeToString(value, Base64.NO_WRAP), "rssi" to rssi, "hash" to hash))
        } else {
          BeaconLinkBus.seen.remove(hash)
        }
        gatt.disconnect()
      }
    }
    val gatt: BluetoothGatt? = device.connectGatt(context, false, callback, BluetoothDevice.TRANSPORT_LE)
    if (gatt == null) {
      BeaconLinkBus.seen.remove(hash)
      readNext()
      return
    }
    current = gatt
    handler.postDelayed({
      if (current === gatt) {
        BeaconLinkBus.seen.remove(hash)
        gatt.disconnect()
        finish(gatt)
      }
    }, READ_TIMEOUT_MS)
  }

  private fun finish(gatt: BluetoothGatt) {
    handler.post {
      gatt.close()
      if (current === gatt) {
        current = null
        readNext()
      }
    }
  }
}
