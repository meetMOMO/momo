import MomoCore
@preconcurrency import WatchConnectivity

/// The wire to the Momo app on the iPhone (MOMO-US-609). What is said on it is decided in Core. It works only while both
/// are near each other. Everything else in this app does without it.
@MainActor
final class Phone: NSObject, WCSessionDelegate {
  private let session: Session

  init(session: Session) {
    self.session = session
    super.init()
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  /// The system hands it over when the iPhone is near, the newest only. It takes nothing while it has not yet seen Momo
  /// on the iPhone, so this is said again whenever something changes there.
  func tell() {
    guard WCSession.default.activationState == .activated else { return }
    try? WCSession.default.updateApplicationContext(session.report)
  }

  nonisolated func session(
    _: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: (any Error)?
  ) {
    Task { @MainActor in tell() }
  }
  nonisolated func sessionCompanionAppInstalledDidChange(_: WCSession) { Task { @MainActor in tell() } }
  nonisolated func sessionReachabilityDidChange(_: WCSession) { Task { @MainActor in tell() } }
  nonisolated func session(
    _: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void
  ) {
    let (errand, reply) = (Errand(message), Reply(send: replyHandler))
    Task { @MainActor in reply.send(await session.run(errand)) }
  }
  /// WatchConnectivity takes the answer on any thread. Its headers do not say so.
  private struct Reply: @unchecked Sendable { let send: ([String: Any]) -> Void }
}
