import AVFoundation
import Foundation
import Testing

@testable import MomoCore

private let env = ProcessInfo.processInfo.environment

/// The app's own code against a real server. `apps/mobile/tests/watch.integration.ts` starts one and says where it is.
@MainActor @Suite("606 · 连真服务器", .enabled(if: env["MOMO_WATCH_SERVER"] != nil)) struct LiveTests {
  @Test func `登录、新建会话、发三条、收到三条回复，朗读能播放`() async throws {
    let box = Box()
    let session = Session(server: URL(string: env["MOMO_WATCH_SERVER"]!)!, version: "0.1.0", vault: box)
    try await session.signIn(user: env["MOMO_WATCH_USER"]!, password: env["MOMO_WATCH_PASSWORD"]!)
    try await session.reload()
    if session.account?.onboarding == "pending" { try await session.skipOnboarding() }
    #expect(session.account?.onboarding == "skipped")
    let id = try await session.start()
    #expect(session.account?.conversations.first?.name == "Apple Watch")
    #expect(session.account?.conversations.first?.created != nil)
    let chat = session.conversation(id)
    let following = Task { await chat.follow() }
    defer { following.cancel() }
    for (count, text) in ["你好", "今天下雨了", "晚上吃什么"].enumerated() {
      for _ in 0..<200 where !(chat.dataVersion != nil && chat.replies.count == count) {
        try await Task.sleep(for: .milliseconds(100))
      }
      chat.text = text
      await chat.send()
      #expect(chat.text == "")
    }
    for _ in 0..<200 where chat.replies.count < 3 { try await Task.sleep(for: .milliseconds(100)) }
    #expect(chat.replies.map(\.input) == ["你好", "今天下雨了", "晚上吃什么"])
    if env["MOMO_WATCH_SPEECH"] != nil {
      #expect(session.channels?.speech == true)
      let sound = try await session.sound(of: chat.replies[0])
      #expect(try AVAudioPlayer(data: sound).duration > 0.5)
    }
    await session.signOut()
    #expect((session.stage, box.read("tokens")) == (.signedOut, nil))
  }

  @Test func `609 · 手机要一个码，手表自己换成登录；手机停掉它，手表就退出，用过的码再也不行`() async throws {
    struct Code: Decodable { let code: String }
    let server = URL(string: env["MOMO_WATCH_SERVER"]!)!
    let kept = Box()
    // What the phone does, by hand: a login of its own that asks for a code and stops the watch's login.
    let phone = Client(server: server, version: "0.1.0", vault: kept) { _ in }
    let user = try await phone.login(user: env["MOMO_WATCH_USER"]!, password: env["MOMO_WATCH_PASSWORD"]!).user
    let mine = try JSONDecoder().decode(Tokens.self, from: #require(kept.read("tokens")))
    let code = (try await phone.call("POST", "/sessions/handoff", ["refresh": mine.refresh]) as Code).code
    let box = Box()
    let session = Session(server: server, version: "0.1.0", vault: box)
    let errand = Errand.signIn(code: code, user: user, server: env["MOMO_WATCH_SERVER"]!)
    let report = await session.run(errand)
    let login = try #require(report["login"])
    #expect(report == ["version": "0.1.0", "user": user, "login": login])
    try await session.reload()
    #expect(session.stage == .signedIn)

    _ = try await phone.data("DELETE", "/sessions/\(login)")
    await #expect(throws: Failure.self) { try await session.reload() }
    #expect((session.stage, box.read("tokens")) == (.signedOut, nil))
    #expect(await session.run(errand)["problem"] == "handoff_refused")
    await phone.logout()
  }
}
