import AVFoundation
import MediaPlayer

// One call's sound (MOMO-US-612). The system's voice chat mode cancels the echo of the loudspeaker. Everything runs on
// `queue`, except what the microphone's own thread hands over.
final class Call {
  let queue = DispatchQueue(label: "com.meetmomo.voice")
  private let tell: (String, Data?) -> Void
  private let session = AVAudioSession.sharedInstance()
  private var engine: AVAudioEngine?
  private var player: AVAudioPlayerNode?
  private var decoder: OpusDecoder?
  private var observers: [NSObjectProtocol] = []
  private var commands: [(MPRemoteCommand, Any)] = []
  private var running = false
  private var paused = false

  init(tell: @escaping (String, Data?) -> Void) {
    self.tell = tell
  }

  func start(title: String, text: String) throws {
    stop()
    running = true
    do {
      try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP, .defaultToSpeaker])
      try session.setPreferredIOBufferDuration(0.02)
      try session.setActive(true)
      try open()
    } catch {
      stop()
      throw error
    }
    observe()
    show(title: title, text: text)
  }

  func play(_ packet: Data) {
    guard running, !paused, let player, let pcm = decoder?.decode(packet) else { return }
    player.scheduleBuffer(pcm)
  }

  func flush() {
    guard running, !paused, let player else { return }
    player.stop()
    player.play()
  }

  // The microphone is off while paused, and the system's sign for it goes out.
  func pause() {
    guard running, !paused else { return }
    paused = true
    close()
  }

  func resume() throws {
    guard running, paused else { return }
    try session.setActive(true)
    try open()
    paused = false
  }

  func stop() {
    guard running else { return }
    running = false
    paused = false
    close()
    observers.forEach(NotificationCenter.default.removeObserver)
    observers = []
    for (command, target) in commands { command.removeTarget(target) }
    commands = []
    DispatchQueue.main.async { MPNowPlayingInfoCenter.default().nowPlayingInfo = nil }
    try? session.setActive(false, options: .notifyOthersOnDeactivation)
  }

  private func open() throws {
    let engine = AVAudioEngine()
    let player = AVAudioPlayerNode()
    guard let encoder = OpusEncoder(), let decoder = OpusDecoder() else { throw Unavailable() }
    // Before anything is connected, because it changes the formats.
    try engine.inputNode.setVoiceProcessingEnabled(true)
    engine.attach(player)
    engine.connect(player, to: engine.mainMixerNode, format: decoder.output)
    let format = engine.inputNode.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0, let ear = Ear(from: format, encoder: encoder) else {
      throw Unavailable()
    }
    engine.inputNode.installTap(onBus: 0, bufferSize: AVAudioFrameCount(format.sampleRate * 0.02), format: format) {
      [weak self] buffer, _ in
      for packet in ear.hear(buffer) { self?.tell("packet", packet) }
    }
    engine.prepare()
    try engine.start()
    player.play()
    self.engine = engine
    self.player = player
    self.decoder = decoder
  }

  private func close() {
    engine?.inputNode.removeTap(onBus: 0)
    player?.stop()
    engine?.stop()
    engine = nil
    player = nil
    decoder = nil
  }

  private func interrupt() {
    guard running, !paused else { return }
    pause()
    tell("interrupted", nil)
  }

  private func observe() {
    func on(_ name: Notification.Name, _ work: @escaping (Notification) -> Void) {
      observers.append(
        NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) { [weak self] note in
          self?.queue.async { work(note) }
        })
    }
    // Another call, an alarm or the assistant. When it is over nothing starts by itself.
    on(AVAudioSession.interruptionNotification) { [weak self] note in
      let type = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
      if type == AVAudioSession.InterruptionType.began.rawValue { self?.interrupt() }
    }
    // Headphones were taken off. The reply must not go on from the loudspeaker for everyone to hear.
    on(AVAudioSession.routeChangeNotification) { [weak self] note in
      let reason = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
      if reason == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue { self?.interrupt() }
    }
    // Another microphone or loudspeaker, with formats of its own.
    on(.AVAudioEngineConfigurationChange) { [weak self] note in
      guard let self, self.running, !self.paused, note.object as? AVAudioEngine === self.engine else { return }
      self.close()
      do { try self.open() } catch {
        self.paused = true
        self.tell("failed", nil)
      }
    }
    on(AVAudioSession.mediaServicesWereResetNotification) { [weak self] _ in
      guard let self, self.running, !self.paused else { return }
      self.paused = true
      self.close()
      self.tell("failed", nil)
    }
  }

  // The lock screen says that a call is on. Its only button hangs up.
  private func show(title: String, text: String) {
    let center = MPRemoteCommandCenter.shared()
    for command in [center.stopCommand, center.pauseCommand, center.togglePlayPauseCommand] {
      command.isEnabled = true
      let target = command.addTarget { [weak self] _ in
        self?.tell("hangUp", nil)
        return .success
      }
      commands.append((command, target))
    }
    DispatchQueue.main.async {
      MPNowPlayingInfoCenter.default().nowPlayingInfo = [
        MPMediaItemPropertyTitle: title,
        MPMediaItemPropertyArtist: text,
        MPNowPlayingInfoPropertyIsLiveStream: true,
        MPNowPlayingInfoPropertyPlaybackRate: 1.0
      ]
    }
  }
}

struct Unavailable: LocalizedError {
  var errorDescription: String? { "The microphone cannot be opened" }
}

// What the microphone gives, in whole packets. Runs on the microphone's thread only.
private final class Ear {
  private let encoder: OpusEncoder
  private let mono: AVAudioFormat
  private let converter: AVAudioConverter
  private var waiting: [Float] = []

  init?(from format: AVAudioFormat, encoder: OpusEncoder) {
    guard
      let mono = AVAudioFormat(
        commonFormat: .pcmFormatFloat32, sampleRate: format.sampleRate, channels: 1, interleaved: false),
      let converter = AVAudioConverter(from: mono, to: encoder.input)
    else { return nil }
    self.encoder = encoder
    self.mono = mono
    self.converter = converter
  }

  func hear(_ buffer: AVAudioPCMBuffer) -> [Data] {
    // With voice processing on there can be several channels. The first one is the cleaned voice.
    guard buffer.frameLength > 0, let from = buffer.floatChannelData,
      let single = AVAudioPCMBuffer(pcmFormat: mono, frameCapacity: buffer.frameLength)
    else { return [] }
    single.frameLength = buffer.frameLength
    let step = buffer.stride
    for index in 0..<Int(buffer.frameLength) { single.floatChannelData![0][index] = from[0][index * step] }
    let room = AVAudioFrameCount(Double(buffer.frameLength) * encoder.input.sampleRate / mono.sampleRate) + 64
    guard let low = AVAudioPCMBuffer(pcmFormat: encoder.input, frameCapacity: room) else { return [] }
    var given = false
    converter.convert(to: low, error: nil) { _, status in
      if given {
        status.pointee = .noDataNow
        return nil
      }
      given = true
      status.pointee = .haveData
      return single
    }
    waiting.append(contentsOf: UnsafeBufferPointer(start: low.floatChannelData![0], count: Int(low.frameLength)))
    var packets: [Data] = []
    let size = Int(OpusEncoder.frames)
    while waiting.count >= size, let frame = AVAudioPCMBuffer(pcmFormat: encoder.input, frameCapacity: OpusEncoder.frames)
    {
      frame.frameLength = OpusEncoder.frames
      for index in 0..<size { frame.floatChannelData![0][index] = waiting[index] }
      waiting.removeFirst(size)
      packets += encoder.encode(frame)
    }
    return packets
  }
}
