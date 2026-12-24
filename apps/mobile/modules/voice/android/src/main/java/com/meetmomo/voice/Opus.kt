package com.meetmomo.voice

import android.media.MediaCodec
import android.media.MediaFormat
import java.nio.ByteBuffer
import java.nio.ByteOrder

// Bare Opus packets in and out, with the codecs Android has had since version 10 (MOMO-US-605, 612).
const val HEAR_RATE = 16_000
const val SPEAK_RATE = 24_000
private const val WAIT_US = 10_000L

private fun format(rate: Int) = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_OPUS, rate, 1)

// 16 kHz mono samples to packets of 20 ms, which the server takes as well as longer ones.
class OpusEncoder {
  private val codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_OPUS)
  private val info = MediaCodec.BufferInfo()
  private var time = 0L

  init {
    try {
      val format = format(HEAR_RATE).apply { setInteger(MediaFormat.KEY_BIT_RATE, 24_000) }
      codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
      codec.start()
    } catch (error: Exception) {
      codec.release()
      throw error
    }
  }

  fun encode(samples: ShortArray, count: Int, packet: (ByteArray) -> Unit) {
    val index = codec.dequeueInputBuffer(WAIT_US)
    if (index >= 0) {
      val buffer = codec.getInputBuffer(index)!!
      buffer.clear()
      buffer.order(ByteOrder.nativeOrder()).asShortBuffer().put(samples, 0, count)
      codec.queueInputBuffer(index, 0, count * 2, time, 0)
      time += count * 1_000_000L / HEAR_RATE
    }
    while (true) {
      val output = codec.dequeueOutputBuffer(info, 0)
      if (output == MediaCodec.INFO_TRY_AGAIN_LATER) return
      if (output < 0) continue
      // The first one describes the stream. The server needs only the sound.
      if (info.size > 0 && info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) packet(read(output))
      codec.releaseOutputBuffer(output, false)
    }
  }

  private fun read(output: Int): ByteArray {
    val buffer = codec.getOutputBuffer(output)!!
    buffer.position(info.offset)
    return ByteArray(info.size).also(buffer::get)
  }

  fun close() {
    runCatching { codec.stop() }
    codec.release()
  }
}

// Packets to samples. The codec says at what rate they come, on most phones 48 kHz.
class OpusDecoder {
  private val codec = MediaCodec.createDecoderByType(MediaFormat.MIMETYPE_AUDIO_OPUS)
  private val info = MediaCodec.BufferInfo()
  private var time = 0L

  init {
    try {
      val format = format(SPEAK_RATE).apply {
        setByteBuffer("csd-0", head())
        // How much to skip at the start, and how much to run in after a jump. There is neither here.
        setByteBuffer("csd-1", nanoseconds(0))
        setByteBuffer("csd-2", nanoseconds(0))
      }
      codec.configure(format, null, null, 0)
      codec.start()
    } catch (error: Exception) {
      codec.release()
      throw error
    }
  }

  fun decode(packet: ByteArray, sound: (samples: ShortArray, rate: Int, channels: Int) -> Unit) {
    val index = codec.dequeueInputBuffer(WAIT_US)
    if (index >= 0) {
      val buffer = codec.getInputBuffer(index)!!
      buffer.clear()
      if (packet.size > buffer.capacity()) return codec.queueInputBuffer(index, 0, 0, time, 0)
      buffer.put(packet)
      codec.queueInputBuffer(index, 0, packet.size, time, 0)
      time += 60_000
    }
    var wait = WAIT_US
    while (true) {
      val output = codec.dequeueOutputBuffer(info, wait)
      if (output == MediaCodec.INFO_TRY_AGAIN_LATER) return
      if (output < 0) continue
      wait = 0
      if (info.size > 0) {
        val buffer = codec.getOutputBuffer(output)!!.order(ByteOrder.nativeOrder())
        buffer.position(info.offset)
        val samples = ShortArray(info.size / 2).also { buffer.asShortBuffer().get(it) }
        val shape = codec.outputFormat
        sound(samples, shape.getInteger(MediaFormat.KEY_SAMPLE_RATE), shape.getInteger(MediaFormat.KEY_CHANNEL_COUNT))
      }
      codec.releaseOutputBuffer(output, false)
    }
  }

  fun close() {
    runCatching { codec.stop() }
    codec.release()
  }

  private fun head(): ByteBuffer = ByteBuffer.allocate(19).order(ByteOrder.LITTLE_ENDIAN).apply {
    put("OpusHead".toByteArray(Charsets.US_ASCII))
    put(1)
    put(1)
    putShort(0)
    putInt(SPEAK_RATE)
    putShort(0)
    put(0)
    flip()
  }

  private fun nanoseconds(value: Long): ByteBuffer =
    ByteBuffer.allocate(8).order(ByteOrder.nativeOrder()).putLong(value).apply { flip() }
}
