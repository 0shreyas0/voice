package expo.modules.beaconlink

import java.util.concurrent.ConcurrentHashMap

object BeaconLinkBus {
  @Volatile var listener: ((String, Map<String, Any?>) -> Unit)? = null
  @Volatile var engine: BleEngine? = null
  @Volatile var served: ByteArray? = null
  @Volatile var servedHash: String? = null
  val seen = ConcurrentHashMap<String, Long>()

  fun emit(name: String, body: Map<String, Any?>) {
    listener?.invoke(name, body)
  }

  fun serve(envelope: ByteArray?, hashHex: String?) {
    served = envelope
    servedHash = hashHex
    if (hashHex != null) seen[hashHex] = System.currentTimeMillis()
    engine?.refreshAdvertising()
  }
}
