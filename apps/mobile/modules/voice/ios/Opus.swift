import AVFoundation

// Bare Opus packets in and out, with what the system brings (MOMO-US-605, 612). One packet is 60 ms of mono sound.
final class OpusEncoder {
  static let rate = 16_000.0
  static let frames: AVAudioFrameCount = 960
  let input = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: rate, channels: 1, interleaved: false)!
  private let output = opusFormat(rate: rate, frames: frames)
  private let converter: AVAudioConverter
  init?() {
    guard let converter = AVAudioConverter(from: input, to: output) else { return nil }
    converter.bitRate = 24_000
    self.converter = converter
  }
  // Exactly `frames` samples.
  func encode(_ pcm: AVAudioPCMBuffer) -> [Data] {
    var given = false
    var packets: [Data] = []
    while true {
      let packet = AVAudioCompressedBuffer(format: output, packetCapacity: 1, maximumPacketSize: 1500)
      var error: NSError?
      let status = converter.convert(to: packet, error: &error) { _, status in
        if given {
          status.pointee = .noDataNow
          return nil
        }
        given = true
        status.pointee = .haveData
        return pcm
      }
      if packet.packetCount > 0, let description = packet.packetDescriptions?.pointee {
        packets.append(
          Data(bytes: packet.data.advanced(by: Int(description.mStartOffset)), count: Int(description.mDataByteSize)))
      }
      if status != .haveData || packet.packetCount == 0 { return packets }
    }
  }
}

final class OpusDecoder {
  static let rate = 24_000.0
  static let frames: AVAudioFrameCount = 1440
  let output = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: rate, channels: 1, interleaved: false)!
  private let input = opusFormat(rate: rate, frames: frames)
  private let converter: AVAudioConverter
  init?() {
    guard let converter = AVAudioConverter(from: input, to: output) else { return nil }
    self.converter = converter
  }
  func decode(_ data: Data) -> AVAudioPCMBuffer? {
    guard !data.isEmpty, data.count <= 4000 else { return nil }
    let packet = AVAudioCompressedBuffer(format: input, packetCapacity: 1, maximumPacketSize: data.count)
    data.copyBytes(to: packet.data.assumingMemoryBound(to: UInt8.self), count: data.count)
    packet.byteLength = UInt32(data.count)
    packet.packetCount = 1
    packet.packetDescriptions?.pointee = AudioStreamPacketDescription(
      mStartOffset: 0, mVariableFramesInPacket: 0, mDataByteSize: UInt32(data.count))
    guard let pcm = AVAudioPCMBuffer(pcmFormat: output, frameCapacity: Self.frames * 2) else { return nil }
    var given = false
    var error: NSError?
    converter.convert(to: pcm, error: &error) { _, status in
      if given {
        status.pointee = .noDataNow
        return nil
      }
      given = true
      status.pointee = .haveData
      return packet
    }
    return error == nil && pcm.frameLength > 0 ? pcm : nil
  }
}

private func opusFormat(rate: Double, frames: AVAudioFrameCount) -> AVAudioFormat {
  var description = AudioStreamBasicDescription(
    mSampleRate: rate, mFormatID: kAudioFormatOpus, mFormatFlags: 0, mBytesPerPacket: 0, mFramesPerPacket: frames,
    mBytesPerFrame: 0, mChannelsPerFrame: 1, mBitsPerChannel: 0, mReserved: 0)
  return AVAudioFormat(streamDescription: &description)!
}
