package com.meetmomo.voice

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Base64
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class Shown : Record {
  @Field val title: String = ""
  @Field val text: String = ""
  @Field val hangUp: String = ""
}

class VoiceModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()
  private val main = Handler(Looper.getMainLooper())
  private var call: Call? = null
  private var asked = false

  override fun definition() = ModuleDefinition {
    Name("MomoVoice")
    Events("packet", "interrupted", "hangUp", "failed")
    Constant("phone") { "${Build.MANUFACTURER} ${Build.MODEL}" }

    AsyncFunction("permission") { permission() }
    AsyncFunction("ask") { promise: Promise ->
      val permissions = appContext.permissions ?: throw Exceptions.PermissionsModuleNotFound()
      // Without the second one a call works too, only its notification does not show.
      val wanted = buildList {
        add(Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) add(Manifest.permission.POST_NOTIFICATIONS)
      }
      permissions.askForPermissions({
        asked = true
        promise.resolve(permission())
      }, *wanted.toTypedArray())
    }
    // All of a call's changes happen on the main thread. Only sound has threads of its own.
    AsyncFunction("start") { shown: Shown ->
      if (permission() != "granted") throw Unavailable()
      call?.stop()
      val next = Call(context) { event, packet ->
        val data = Bundle()
        packet?.let { data.putString("data", Base64.encodeToString(it, Base64.NO_WRAP)) }
        sendEvent(event, data)
      }
      call = next
      try {
        next.start(shown)
      } catch (error: Exception) {
        next.stop()
        call = null
        throw Unavailable(error)
      }
    }.runOnQueue(Queues.MAIN)
    Function("play") { packet: String -> call?.play(Base64.decode(packet, Base64.DEFAULT)) }
    Function("flush") { call?.flush() }
    AsyncFunction<Unit>("pause") { call?.pause() }.runOnQueue(Queues.MAIN)
    AsyncFunction<Unit>("resume") {
      try {
        call?.resume()
      } catch (error: Exception) {
        throw Unavailable(error)
      }
    }.runOnQueue(Queues.MAIN)
    AsyncFunction<Unit>("stop") { end() }.runOnQueue(Queues.MAIN)
    AsyncFunction("wait") { ms: Double, promise: Promise ->
      main.postDelayed({ promise.resolve() }, ms.toLong())
    }
    // The app is closing or its JavaScript starts over. No microphone may stay on.
    OnDestroy { main.post { end() } }
  }

  private fun end() {
    call?.stop()
    call = null
  }

  private fun permission(): String {
    val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO)
    if (granted == PackageManager.PERMISSION_GRANTED) return "granted"
    // Android does not tell a refusal from never having been asked. This only knows about the present run.
    return if (asked) "denied" else "undetermined"
  }
}
