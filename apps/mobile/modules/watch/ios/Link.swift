import WatchConnectivity

// The wire to the Momo app on the user's Apple Watch (MOMO-US-609). It carries plain texts both ways and does not know
// what they mean. Everything runs on the main queue, except what the system calls by itself.
final class Link: NSObject, WCSessionDelegate {
  private let changed: ([String: Any]) -> Void
  private var waiting: [() -> Void] = []
  // What it last said in an answer, until it says something by itself. The answer is there at once, the other may take
  // a while.
  private var answered: [String: String]?

  init(changed: @escaping ([String: Any]) -> Void) {
    self.changed = changed
  }

  // `reported` is the last thing the watch said about itself. The system keeps it while the watch is away.
  func state(_ answer: @escaping ([String: Any]) -> Void) {
    ready { answer(self.current) }
  }

  // Only while the app on the watch is open and near: a message that cannot be delivered now is given up, never kept.
  func send(_ message: [String: String], _ answer: @escaping ([String: String]) -> Void) {
    ready {
      let session = WCSession.default
      guard session.activationState == .activated, session.isReachable else {
        return answer(["problem": "away"])
      }
      session.sendMessage(message) { reply in
        DispatchQueue.main.async {
          self.answered = Self.texts(reply)
          answer(Self.texts(reply))
          self.tell()
        }
      } errorHandler: { error in
        // It may have arrived all the same when only the answer is missing.
        let late = (error as? WCError)?.code == .messageReplyTimedOut
        DispatchQueue.main.async { answer(["problem": late ? "silent" : "away"]) }
      }
    }
  }

  // Nothing about the watch is known before the session is up. That takes a moment the first time.
  private func ready(_ work: @escaping () -> Void) {
    guard WCSession.isSupported() else { return work() }
    // Also when it is up already: the session outlives the JavaScript, and this object does not.
    WCSession.default.delegate = self
    guard WCSession.default.activationState != .activated else { return work() }
    waiting.append(work)
    guard waiting.count == 1 else { return }
    WCSession.default.activate()
  }

  private var current: [String: Any] {
    guard WCSession.isSupported(), WCSession.default.activationState == .activated else {
      return ["paired": false, "installed": false, "reachable": false, "reported": [String: String]()]
    }
    let session = WCSession.default
    return [
      "paired": session.isPaired, "installed": session.isWatchAppInstalled, "reachable": session.isReachable,
      "reported": answered ?? Self.texts(session.receivedApplicationContext)
    ]
  }
  private static func texts(_ message: [String: Any]) -> [String: String] { message.compactMapValues { $0 as? String } }
  private func tell() {
    DispatchQueue.main.async { self.changed(self.current) }
  }

  func session(_: WCSession, activationDidCompleteWith _: WCSessionActivationState, error _: Error?) {
    DispatchQueue.main.async {
      let work = self.waiting
      self.waiting = []
      work.forEach { $0() }
      self.tell()
    }
  }
  func sessionWatchStateDidChange(_: WCSession) { tell() }
  func sessionReachabilityDidChange(_: WCSession) { tell() }
  func session(_: WCSession, didReceiveApplicationContext _: [String: Any]) {
    DispatchQueue.main.async { self.answered = nil }
    tell()
  }
  func sessionDidBecomeInactive(_: WCSession) {}
  // The user has put on another watch.
  func sessionDidDeactivate(_ session: WCSession) {
    DispatchQueue.main.async { self.answered = nil }
    session.activate()
  }
}
