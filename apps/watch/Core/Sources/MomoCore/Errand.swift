import Foundation

/// What the Momo app on the iPhone asks of the watch (MOMO-US-609). WatchConnectivity carries plain values only, and
/// apps/mobile/src/watch.ts writes and reads the same words.
public enum Errand: Equatable, Sendable {
  /// `code` signs one device in, once. `user` says whose it is, and `server` where it holds.
  case signIn(code: String, user: String, server: String)
  /// `login` is the one the phone has stopped. Without it, whatever login the watch has.
  case signOut(login: String?)

  public init?(_ message: [String: Any]) {
    func text(_ name: String) -> String? { message[name] as? String }
    switch text("do") {
    case "sign_in":
      guard let code = text("code"), let user = text("user"), let server = text("server") else { return nil }
      self = .signIn(code: code, user: user, server: server)
    case "sign_out": self = .signOut(login: text("login"))
    default: return nil
    }
  }
}

extension Session {
  /// What the phone may know: who is signed in, which login that is, and the version of this app. Never a token.
  public var report: [String: String] {
    var report = ["version": version]
    report["user"] = holder?.user
    report["login"] = holder?.login
    return report
  }

  /// The answer is the report, with the code of what went wrong under `problem`. `nil`: a newer phone asks for something
  /// this app does not know.
  public func run(_ errand: Errand?) async -> [String: String] {
    guard let errand else { return report.merging(["problem": "app_outdated"]) { $1 } }
    var problem: String?
    let before = self.errand
    // In a task of its own, so that whoever waits for the answer may go away without stopping it half-way.
    let task = Task {
      await before?.value
      do { try await perform(errand) } catch { problem = Failure.told(error)?.code }
    }
    self.errand = task
    await task.value
    return problem.map { report.merging(["problem": $0]) { $1 } } ?? report
  }

  private func perform(_ errand: Errand) async throws {
    switch errand {
    case .signOut(let login):
      // It may have another one by now, which nobody asked to end.
      if login == nil || login == holder?.login { await signOut() }
    case .signIn(let code, let user, let server):
      // The code is worth nothing anywhere else, and no other server should see it.
      guard server == self.server.absoluteString.trimmingSuffix("/") else {
        throw Failure("other_server", retry: false)
      }
      if holder?.user == user {
        // Nothing to do, unless the login was stopped somewhere and the watch has not noticed yet.
        do { return _ = try await client.data("GET", "/channels") } catch let failure as Failure {
          if failure.code != "signed_out" { throw failure }
        }
      }
      enter(try await client.login(code: code))
    }
  }
}
extension String {
  fileprivate func trimmingSuffix(_ suffix: String) -> String { hasSuffix(suffix) ? String(dropLast(suffix.count)) : self }
}
