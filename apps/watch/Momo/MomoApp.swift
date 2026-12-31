import MomoCore
import SwiftUI

let words = Wording.current

@main
struct MomoApp: App {
  @State private var session: Session
  @State private var phone: Phone
  @Environment(\.scenePhase) private var phase

  init() {
    let info = Bundle.main.infoDictionary!
    guard let server = (info["MomoServer"] as? String).flatMap(URL.init), server.host() != nil else {
      fatalError("MOMO_APP_SERVER 没有填")
    }
    let keychain = Keychain()
    keychain.forgetEarlierInstall()
    let session = Session(server: server, version: info["CFBundleShortVersionString"] as! String, vault: keychain)
    _session = State(initialValue: session)
    _phone = State(initialValue: Phone(session: session))
  }

  var body: some Scene {
    WindowGroup {
      Group {
        switch session.stage {
        case .signedOut: Login()
        // The phone can put another account in its place, and nothing of the one before may stay on the screen.
        case .signedIn: Home().id(session.holder)
        case .outdated:
          ScrollView {
            VStack(alignment: .leading, spacing: 8) {
              Text(words.outdated.title).font(.headline)
              Text(words.outdated.text)
            }
          }
        }
      }
      // With the wrist down, on the screen that stays on and in the list of open apps, nothing of a chat can be read.
      .overlay { if phase != .active { Color.black.ignoresSafeArea().overlay { Text(verbatim: "Momo").font(.title3) } } }
      .environment(session)
      .onChange(of: session.report) { phone.tell() }
      .task(id: phase) {
        guard phase == .active else { return }
        await session.askNotice()
        while !Task.isCancelled {
          session.active(touched: false)
          try? await Task.sleep(for: .seconds(60))
        }
      }
      .alert(
        words.rest.text.filled("hours", String(session.restHours ?? 0)),
        isPresented: Binding { session.restHours != nil } set: { if !$0 { session.rested() } }
      ) {
        Button(words.rest.dismiss) { session.rested() }
      }
    }
  }
}

/// One thing at a time: while it runs the buttons rest, and what went wrong is said.
@MainActor @Observable
final class Work {
  private(set) var busy = false
  private(set) var problem: String?
  func run(_ work: @escaping () async throws -> Void) {
    guard !busy else { return }
    (busy, problem) = (true, nil)
    Task {
      do { try await work() } catch { problem = Failure.told(error).map { words.failed($0) } }
      busy = false
    }
  }
}
struct Problem: View {
  let text: String?
  var body: some View {
    if let text { Text(text).font(.footnote).foregroundStyle(.red) }
  }
}
