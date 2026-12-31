package com.meetmomo.bluetooth

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.BluetoothStatusCodes
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import android.os.SystemClock
import android.util.Base64
import expo.modules.kotlin.Promise
import java.util.UUID

// The one connection to a display (MOMO-US-627). Everything here runs on the main thread: the system reports there too,
// because `main` is handed to it. The page asks for the permission before any of this is called.
@SuppressLint("MissingPermission")
class Radio(private val context: Context, private val tell: (event: String, data: Bundle) -> Unit) {
  private val main = Handler(Looper.getMainLooper())
  private val adapter: BluetoothAdapter? = context.getSystemService(BluetoothManager::class.java)?.adapter
  private var search: ScanCallback? = null
  private val found = mutableMapOf<String, BluetoothDevice>()
  private val told = mutableMapOf<String, String>()
  private var link: Link? = null
  // When the last searches began.
  private val starts = mutableListOf<Long>()
  // Not every phone reports the end of a connection when Bluetooth is switched off.
  private val switched = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      val state = intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, BluetoothAdapter.ERROR)
      if (state == BluetoothAdapter.STATE_TURNING_OFF || state == BluetoothAdapter.STATE_OFF)
        end("Bluetooth was switched off")
    }
  }

  fun state(): String {
    if (adapter == null || !context.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE))
      return "unsupported"
    if (!adapter.isEnabled) return "off"
    // Up to Android 11 the search finds nothing while the location is switched off, and does not say why.
    val location = context.getSystemService(LocationManager::class.java)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S && location?.isLocationEnabled == false) return "location"
    return "on"
  }

  fun start(service: String) {
    stop()
    val scanner = adapter?.bluetoothLeScanner ?: throw IllegalStateException("Bluetooth is off")
    val uuid = ParcelUuid.fromString(service)
    found.clear()
    told.clear()
    // The system leaves out a sixth search within half a minute without a word.
    val now = SystemClock.elapsedRealtime()
    starts.removeAll { now - it > 30_000 }
    if (starts.size >= 5) return tell("failed", Bundle())
    starts.add(now)
    val next = object : ScanCallback() {
      override fun onScanResult(type: Int, result: ScanResult) {
        if (search === this) heard(uuid, result)
      }

      override fun onScanFailed(error: Int) {
        if (search !== this) return
        search = null
        tell("failed", Bundle())
      }
    }
    search = next
    scanner.startScan(
      listOf(ScanFilter.Builder().setServiceUuid(uuid).build()),
      ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(),
      next
    )
  }

  fun stop() {
    val old = search ?: return
    search = null
    try {
      adapter?.bluetoothLeScanner?.stopScan(old)
    } catch (error: IllegalStateException) {
      // Bluetooth was switched off, and the search ended with it.
    }
  }

  private fun heard(service: ParcelUuid, result: ScanResult) {
    val key = result.device.address
    val name = result.scanRecord?.deviceName ?: ""
    val id = result.scanRecord?.getServiceData(service)?.takeIf { it.size == 8 }
      ?.joinToString("") { "%02x".format(it.toInt() and 0xff) }
    found[key] = result.device
    // The same display is heard many times a second.
    val news = "$name $id"
    if (told[key] == news) return
    told[key] = news
    tell("found", Bundle().apply {
      putString("key", key)
      putString("name", name)
      putInt("rssi", result.rssi)
      if (id != null) putString("id", id)
    })
  }

  // `uuids`: the service, what is written to, and what sends notices.
  fun connect(key: String, uuids: List<String>, promise: Promise) {
    end("Another connection was asked for", true)
    stop()
    val device = found[key]
    if (device == null || adapter?.isEnabled != true) return promise.reject(Unavailable("This display is not there"))
    val next = try {
      Link(key, uuids.map(UUID::fromString), promise)
    } catch (error: IllegalArgumentException) {
      return promise.reject(Unavailable("Not a UUID", error))
    }
    link = next
    context.registerReceiver(switched, IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED))
    // The system's own limit is half a minute.
    limit(next, 12_000, "The display does not answer")
    next.gatt = try {
      device.connectGatt(context, false, next, BluetoothDevice.TRANSPORT_LE, BluetoothDevice.PHY_LE_1M_MASK, main)
    } catch (error: RuntimeException) {
      // Such as a permission that was taken away just now.
      null
    }
    if (next.gatt == null) end("Bluetooth is off")
  }

  fun write(key: String, text: String, answered: Boolean, promise: Promise) {
    val link = link?.takeIf { it.key == key && it.connecting == null && it.writing == null }
    val gatt = link?.gatt
    val target = link?.write
    if (link == null || gatt == null || target == null)
      return promise.reject(Unavailable("Nothing can be written now"))
    val part = try {
      Base64.decode(text, Base64.DEFAULT)
    } catch (error: IllegalArgumentException) {
      return promise.reject(Unavailable("Not Base64", error))
    }
    link.writing = promise
    limit(link, 8_000, "The display does not take what is sent")
    val kind =
      if (answered) BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
      else BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
    val taken = try {
      send(gatt, target, part, kind)
    } catch (error: RuntimeException) {
      false
    }
    if (!taken) end("The system does not take what is sent")
  }

  fun disconnect(key: String) {
    if (link?.key == key) end("Disconnected", true)
  }

  fun close() {
    stop()
    end("The app is closing", true)
  }

  // Every way a connection ends comes through here, so that nobody waits for ever.
  private fun end(why: String, asked: Boolean = false) {
    val old = link ?: return
    link = null
    context.unregisterReceiver(switched)
    main.removeCallbacksAndMessages(old)
    old.gatt?.disconnect()
    old.gatt?.close()
    val ready = old.connecting == null
    old.connecting?.reject(Unavailable(why))
    old.writing?.reject(Unavailable(why))
    if (ready && !asked) tell("closed", Bundle().apply { putString("key", old.key) })
  }

  private fun limit(link: Link, ms: Long, why: String) {
    main.removeCallbacksAndMessages(link)
    main.postDelayed({ if (this.link === link) end(why) }, link, ms)
  }

  // Android 13 has new functions for both, which do not keep the bytes in a place that others can change.
  @Suppress("DEPRECATION")
  private fun send(gatt: BluetoothGatt, to: BluetoothGattCharacteristic, part: ByteArray, kind: Int): Boolean {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
      return gatt.writeCharacteristic(to, part, kind) == BluetoothStatusCodes.SUCCESS
    to.writeType = kind
    to.value = part
    return gatt.writeCharacteristic(to)
  }

  @Suppress("DEPRECATION")
  private fun switchOn(gatt: BluetoothGatt, notices: BluetoothGattDescriptor): Boolean {
    val on = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
      return gatt.writeDescriptor(notices, on) == BluetoothStatusCodes.SUCCESS
    notices.value = on
    return gatt.writeDescriptor(notices)
  }

  private inner class Link(val key: String, private val uuids: List<UUID>, promise: Promise) : BluetoothGattCallback() {
    var gatt: BluetoothGatt? = null
    var write: BluetoothGattCharacteristic? = null
    // Whoever waits for the connection, or for the last part that was written.
    var connecting: Promise? = promise
    var writing: Promise? = null
    private var looked = false

    // The system may still report about a connection that has ended here.
    private val over get() = link !== this

    override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, state: Int) {
      if (over) return
      if (status != BluetoothGatt.GATT_SUCCESS || state != BluetoothProfile.STATE_CONNECTED)
        return end("The connection ended ($status)")
      // Without it a part has room for 20 bytes only. The display says how long parts may be, so a refusal is no harm.
      if (!gatt.requestMtu(247)) look(gatt)
    }

    override fun onMtuChanged(gatt: BluetoothGatt, mtu: Int, status: Int) {
      if (!over) look(gatt)
    }

    // The display may ask for another size too, and is looked through only once.
    private fun look(gatt: BluetoothGatt) {
      if (looked) return
      looked = true
      if (!gatt.discoverServices()) end("The display does not answer")
    }

    override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
      if (over) return
      val service = gatt.getService(uuids[0])
      val notices = service?.getCharacteristic(uuids[2])
      val switch = notices?.getDescriptor(noticeSwitch)
      write = service?.getCharacteristic(uuids[1])
      if (write == null || notices == null || switch == null) return end("This is no display of Momo")
      if (!gatt.setCharacteristicNotification(notices, true) || !switchOn(gatt, switch))
        end("The display sends no notices")
    }

    override fun onDescriptorWrite(gatt: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) {
      if (over) return
      if (status != BluetoothGatt.GATT_SUCCESS) return end("The display sends no notices")
      main.removeCallbacksAndMessages(this)
      connecting?.resolve()
      connecting = null
    }

    override fun onCharacteristicWrite(gatt: BluetoothGatt, to: BluetoothGattCharacteristic, status: Int) {
      if (over) return
      main.removeCallbacksAndMessages(this)
      val waiting = writing
      writing = null
      if (status == BluetoothGatt.GATT_SUCCESS) waiting?.resolve()
      else waiting?.reject(Unavailable("The display refused what was sent ($status)"))
    }

    // Android 13 and later call this one, older ones the one below.
    override fun onCharacteristicChanged(gatt: BluetoothGatt, from: BluetoothGattCharacteristic, value: ByteArray) =
      arrived(value)

    @Deprecated("Deprecated in Java")
    @Suppress("DEPRECATION")
    override fun onCharacteristicChanged(gatt: BluetoothGatt, from: BluetoothGattCharacteristic) {
      arrived(from.value ?: return)
    }

    private fun arrived(part: ByteArray) {
      if (over) return
      tell("part", Bundle().apply {
        putString("key", key)
        putString("data", Base64.encodeToString(part, Base64.NO_WRAP))
      })
    }
  }

  private companion object {
    // The same in every device: whether it sends notices.
    val noticeSwitch: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
  }
}
