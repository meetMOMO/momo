import AVFoundation
import ExpoModulesCore

struct Shown: Record {
  @Field var title = ""
  @Field var text = ""
  @Field var hangUp = ""
}

public final class VoiceModule: Module {
  private lazy var call = Call { [weak self] event, data in
    self?.sendEvent(event, data.map { ["data": $0.base64EncodedString()] } ?? [:])
  }

  public func definition() -> ModuleDefinition {
    Name("MomoVoice")
    Events("packet", "interrupted", "hangUp", "failed")
    Constant("phone") { () -> String in
      var system = utsname()
      uname(&system)
      return withUnsafeBytes(of: &system.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
    }

    AsyncFunction("permission") { () -> String in Self.permission }
    AsyncFunction("ask") { (promise: Promise) in
      let answered: (Bool) -> Void = { _ in promise.resolve(Self.permission) }
      if #available(iOS 17, *) {
        AVAudioApplication.requestRecordPermission(completionHandler: answered)
      } else {
        AVAudioSession.sharedInstance().requestRecordPermission(answered)
      }
    }
    AsyncFunction("start") { (shown: Shown) in try self.call.start(title: shown.title, text: shown.text) }
      .runOnQueue(call.queue)
    Function("play") { (packet: String) in
      guard let data = Data(base64Encoded: packet) else { return }
      self.call.queue.async { self.call.play(data) }
    }
    Function("flush") { self.call.queue.async { self.call.flush() } }
    AsyncFunction("pause") { self.call.pause() }.runOnQueue(call.queue)
    AsyncFunction("resume") { try self.call.resume() }.runOnQueue(call.queue)
    AsyncFunction("stop") { self.call.stop() }.runOnQueue(call.queue)
    AsyncFunction("wait") { (ms: Double, promise: Promise) in
      DispatchQueue.global().asyncAfter(deadline: .now() + ms / 1000) { promise.resolve() }
    }
    // The app is closing or its JavaScript starts over. No microphone may stay on.
    OnDestroy { self.call.queue.sync { self.call.stop() } }
  }

  private static var permission: String {
    if #available(iOS 17, *) {
      switch AVAudioApplication.shared.recordPermission {
      case .granted: return "granted"
      case .denied: return "denied"
      default: return "undetermined"
      }
    }
    switch AVAudioSession.sharedInstance().recordPermission {
    case .granted: return "granted"
    case .denied: return "denied"
    default: return "undetermined"
    }
  }
}
