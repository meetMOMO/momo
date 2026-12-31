package com.meetmomo.voice

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.Process
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

// One call's sound (MOMO-US-612). The system's communication mode cancels the echo of the loudspeaker. `start`,
// `pause`, `resume` and `stop` run on the main thread, `play` and `flush` anywhere.
class Call(private val context: Context, private val tell: (event: String, packet: ByteArray?) -> Unit) {
  private val audio = context.getSystemService(AudioManager::class.java)
  private val main = Handler(Looper.getMainLooper())
  private var running = false
  private var paused = false
  private var modeBefore = AudioManager.MODE_NORMAL
  // Whether the link to a Bluetooth headset was asked for. Only before Android 12.
  private var linked = false
  @Volatile private var ear: Ear? = null
  @Volatile private var mouth: Mouth? = null

  // Another call, an alarm or the assistant. When it is over nothing starts by itself.
  private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
    .setAudioAttributes(attributes)
    .setOnAudioFocusChangeListener({ change -> if (change < 0) interrupt() }, main)
    .build()

  private val devices = object : AudioDeviceCallback() {
    // Headphones were taken off. The reply must not go on from the loudspeaker for everyone to hear.
    override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) {
      if (removed.any { it.type in near && it.isSink }) interrupt()
    }

    override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) {
      if (running && !paused) route()
    }
  }

  fun start(shown: Shown) {
    running = true
    modeBefore = audio.mode
    if (audio.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) throw Unavailable()
    audio.mode = AudioManager.MODE_IN_COMMUNICATION
    audio.registerAudioDeviceCallback(devices, main)
    CallService.start(context, shown) { tell("hangUp", null) }
    open()
  }

  fun play(packet: ByteArray) {
    mouth?.play(packet)
  }

  fun flush() {
    mouth?.flush()
  }

  // The microphone is off while paused, and the system's sign for it goes out.
  fun pause() {
    if (!running || paused) return
    paused = true
    close()
  }

  fun resume() {
    if (!running || !paused) return
    if (audio.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) throw Unavailable()
    audio.mode = AudioManager.MODE_IN_COMMUNICATION
    open()
    paused = false
  }

  fun stop() {
    if (!running) return
    running = false
    paused = false
    close()
    runCatching { audio.unregisterAudioDeviceCallback(devices) }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) audio.clearCommunicationDevice()
    audio.mode = modeBefore
    audio.abandonAudioFocusRequest(focus)
    CallService.stop(context)
  }

  private fun open() {
    route()
    val mouth = Mouth()
    this.mouth = mouth
    try {
      ear = Ear({ tell("packet", it) }) { main.post { if (running && !paused) { pause(); tell("failed", null) } } }
    } catch (error: Exception) {
      close()
      throw error
    }
  }

  private fun close() {
    ear?.close()
    ear = null
    mouth?.close()
    mouth = null
    // Newer systems are told in `stop`. Older ones keep the link and the loudspeaker on, even in their normal mode.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
      link(false)
      @Suppress("DEPRECATION")
      audio.isSpeakerphoneOn = false
    }
  }

  private fun interrupt() {
    if (!running || paused) return
    pause()
    tell("interrupted", null)
  }

  // Headphones when there are any, the loudspeaker otherwise. A call without a phone at the ear.
  private fun route() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val offered = audio.availableCommunicationDevices
      val best = near.firstNotNullOfOrNull { type -> offered.find { it.type == type } }
        ?: offered.find { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
      best?.let(audio::setCommunicationDevice)
      return
    }
    @Suppress("DEPRECATION")
    val headphones = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { it.type in near }
    @Suppress("DEPRECATION")
    audio.isSpeakerphoneOn = !headphones
    val bluetooth = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
      .any { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO }
    link(bluetooth)
  }

  // Android 10 counts how often the link was asked for, and ends it only after as many stops. `route` runs several times
  // in a call.
  @Suppress("DEPRECATION")
  private fun link(on: Boolean) {
    if (on == linked) return
    linked = on
    if (on) audio.startBluetoothSco() else audio.stopBluetoothSco()
  }

  private companion object {
    val attributes: AudioAttributes = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
      .build()

    // Only the user hears these. The first one that is there is used.
    val near = buildList {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) add(AudioDeviceInfo.TYPE_BLE_HEADSET)
      add(AudioDeviceInfo.TYPE_BLUETOOTH_SCO)
      add(AudioDeviceInfo.TYPE_WIRED_HEADSET)
      add(AudioDeviceInfo.TYPE_WIRED_HEADPHONES)
      add(AudioDeviceInfo.TYPE_USB_HEADSET)
    }
  }

  // The microphone on a thread of its own, 20 ms at a time.
  private class Ear(private val packet: (ByteArray) -> Unit, private val failed: () -> Unit) {
    @Volatile private var open = true
    private val encoder = OpusEncoder()
    private val record: AudioRecord
    private val echo: AcousticEchoCanceler?

    init {
      val size = HEAR_RATE / 50
      val shape = AudioFormat.Builder()
        .setSampleRate(HEAR_RATE)
        .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
        .build()
      val least = AudioRecord.getMinBufferSize(HEAR_RATE, shape.channelMask, shape.encoding)
      record = build(shape, maxOf(least, size * 2 * 4))
      echo = if (AcousticEchoCanceler.isAvailable()) AcousticEchoCanceler.create(record.audioSessionId) else null
      echo?.enabled = true
      if (record.state == AudioRecord.STATE_INITIALIZED) runCatching { record.startRecording() }
      if (record.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
        release()
        throw Unavailable()
      }
      thread(name = "momo-ear") {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
        val samples = ShortArray(size)
        try {
          while (open) {
            val count = record.read(samples, 0, size)
            if (count < 0) throw IllegalStateException("read $count")
            if (count > 0 && open) encoder.encode(samples, count, packet)
          }
        } catch (error: Exception) {
          if (open) failed()
        } finally {
          release()
        }
      }
    }

    // The permission was looked at before the call started.
    @SuppressLint("MissingPermission")
    private fun build(shape: AudioFormat, bytes: Int) = try {
      AudioRecord.Builder()
        .setAudioSource(MediaRecorder.AudioSource.VOICE_COMMUNICATION)
        .setAudioFormat(shape)
        .setBufferSizeInBytes(bytes)
        .build()
    } catch (error: Exception) {
      encoder.close()
      throw error
    }

    fun close() {
      open = false
      // Ends a read that is waiting. The thread then lets go of everything.
      runCatching { record.stop() }
    }

    private fun release() {
      echo?.release()
      record.release()
      encoder.close()
    }
  }

  // The loudspeaker on a thread of its own, because writing waits for what is still playing.
  private class Mouth {
    private val waiting = LinkedBlockingQueue<ByteArray>()
    @Volatile private var open = true
    @Volatile private var track: AudioTrack? = null
    // Counts up with every flush, so that sound decoded just before one is not played after it.
    @Volatile private var turn = 0

    init {
      thread(name = "momo-mouth") {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
        val decoder = runCatching { OpusDecoder() }.getOrNull()
        try {
          while (open && decoder != null) {
            val packet = waiting.poll(200, TimeUnit.MILLISECONDS) ?: continue
            val mine = turn
            runCatching {
              decoder.decode(packet) { samples, rate, channels ->
                if (open && mine == turn) speaker(rate, channels).write(samples, 0, samples.size)
              }
            }
          }
        } finally {
          decoder?.close()
          synchronized(this) {
            track?.release()
            track = null
          }
        }
      }
    }

    fun play(packet: ByteArray) {
      if (open) waiting.offer(packet)
    }

    fun flush() {
      turn++
      waiting.clear()
      synchronized(this) {
        track?.run {
          pause()
          flush()
          play()
        }
      }
    }

    fun close() {
      open = false
      flush()
      // Ends a write that is waiting.
      synchronized(this) { runCatching { track?.stop() } }
    }

    private fun speaker(rate: Int, channels: Int): AudioTrack = synchronized(this) {
      track ?: run {
        val mask = if (channels == 1) AudioFormat.CHANNEL_OUT_MONO else AudioFormat.CHANNEL_OUT_STEREO
        val shape = AudioFormat.Builder()
          .setSampleRate(rate)
          .setChannelMask(mask)
          .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
          .build()
        val least = AudioTrack.getMinBufferSize(rate, mask, AudioFormat.ENCODING_PCM_16BIT)
        AudioTrack.Builder()
          .setAudioAttributes(attributes)
          .setAudioFormat(shape)
          // 120 ms: enough for an uneven network, and quickly silent.
          .setBufferSizeInBytes(maxOf(least, rate * channels * 2 * 120 / 1000))
          .setTransferMode(AudioTrack.MODE_STREAM)
          .build()
          .also {
            it.play()
            track = it
          }
      }
    }
  }
}
