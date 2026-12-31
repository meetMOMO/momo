package com.meetmomo.bluetooth

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BluetoothModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()
  private var made: Radio? = null
  private val radio: Radio
    get() = made ?: Radio(context) { event, data -> sendEvent(event, data) }.also { made = it }
  private var asked = false

  // Up to Android 11 a search needs the location. Later versions have permissions of their own for it.
  private val wanted =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
      arrayOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
    else arrayOf(Manifest.permission.ACCESS_FINE_LOCATION)

  override fun definition() = ModuleDefinition {
    Name("MomoBluetooth")
    Events("found", "failed", "part", "closed")

    AsyncFunction("permission") { permission() }
    AsyncFunction("ask") { promise: Promise ->
      val permissions = appContext.permissions ?: throw Exceptions.PermissionsModuleNotFound()
      permissions.askForPermissions({
        asked = true
        promise.resolve(permission())
      }, *wanted)
    }
    // Everything of a connection happens on the main thread, also what the system reports.
    AsyncFunction("state") { radio.state() }.runOnQueue(Queues.MAIN)
    AsyncFunction("start") { service: String ->
      try {
        radio.start(service)
      } catch (error: Exception) {
        throw Unavailable("The search did not start", error)
      }
    }.runOnQueue(Queues.MAIN)
    AsyncFunction<Unit>("stop") { made?.stop() }.runOnQueue(Queues.MAIN)
    AsyncFunction("connect") { key: String, service: String, writes: String, notices: String, promise: Promise ->
      radio.connect(key, listOf(service, writes, notices), promise)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("write") { key: String, data: String, answered: Boolean, promise: Promise ->
      radio.write(key, data, answered, promise)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("disconnect") { key: String -> made?.disconnect(key) ?: Unit }.runOnQueue(Queues.MAIN)
    // The app is closing or its JavaScript starts over. No connection may stay.
    OnDestroy {
      Handler(Looper.getMainLooper()).post {
        made?.close()
        made = null
      }
    }
  }

  private fun permission(): String {
    val granted = wanted.all { context.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }
    if (granted) return "granted"
    // Android does not tell a refusal from never having been asked. This only knows about the present run.
    return if (asked) "denied" else "undetermined"
  }
}
