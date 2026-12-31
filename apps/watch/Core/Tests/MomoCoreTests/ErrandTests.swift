import Foundation
import Testing

@testable import MomoCore

private let origin = "https://momo.example.com"

@MainActor private func watch(signedIn: Bool = false) async throws -> (Server, Box, Session) {
  let (server, box) = (Server(), Box())
  let session = Session(server: URL(string: origin + "/")!, version: "0.1.0", vault: box) { try await server.handle($0) }
  if signedIn { try await session.signIn(user: "xiaoyu", password: "right") }
  return (server, box, session)
}
private func signIn(_ code: String, _ user: String = "local:xiaoyu", at server: String = origin) -> Errand? {
  Errand(["do": "sign_in", "code": code, "user": user, "server": server])
}

@MainActor @Suite("609 · 手机帮手表登录") struct ErrandTests {
  @Test func `609.2 · 拿到手机给的码，自己换成登录；报告里写明是谁、哪一次登录和版本，没有令牌`() async throws {
    let (server, box, session) = try await watch()
    #expect(session.report == ["version": "0.1.0"])
    await server.give("one", "local:xiaoyu")
    let answer = await session.run(signIn("one"))
    #expect(answer == ["version": "0.1.0", "user": "local:xiaoyu", "login": "login-1"])
    #expect((session.stage, session.report) == (.signedIn, answer))
    // Opened again without the phone, it is still signed in.
    let later = Session(server: URL(string: origin)!, version: "0.1.0", vault: box) { try await server.handle($0) }
    #expect((later.stage, later.report) == (.signedIn, answer))
    try await later.client.data("GET", "/x")
  }

  @Test func `609.2 · 连着点两次，两个码一起到：只登录一次`() async throws {
    let (server, _, session) = try await watch()
    await server.give("one", "local:xiaoyu")
    await server.give("two", "local:xiaoyu")
    async let first = session.run(signIn("one"))
    async let second = session.run(signIn("two"))
    #expect(await first == second)
    #expect(await server.count("POST /login/handoff") == 1)
  }

  @Test func `609.5 · 已经登录着同一个账号：什么都不变。登录在别处停掉了还不知道：重新登录`() async throws {
    let (server, box, session) = try await watch(signedIn: true)
    let kept = box.read("tokens")
    await server.give("one", "local:xiaoyu")
    #expect(await session.run(signIn("one"))["problem"] == nil)
    #expect((box.read("tokens"), await server.count("POST /login/handoff")) == (kept, 0))
    await server.endLogin()
    #expect(await session.run(signIn("one"))["login"] == "login-1")
    // The news of the end comes a moment later and must not undo it.
    try await Task.sleep(for: .milliseconds(100))
    #expect((session.stage, session.expired) == (.signedIn, false))
  }

  @Test func `609.5 · 换一个账号：旧的先在服务器上退出，前一个人的字和会话都不留`() async throws {
    let (server, box, session) = try await watch(signedIn: true)
    let chat = Conversation(client: session.client, vault: box, user: "local:xiaoyu", id: "c")
    await chat.read()
    chat.text = "还没发"
    let before = session.conversation("c")
    await server.give("one", "local:laowang")
    #expect(await session.run(signIn("one", "local:laowang"))["user"] == "local:laowang")
    #expect(await server.left == ["access-0"])
    #expect((box.read("draft"), session.account == nil) == (nil, true))
    #expect(session.conversation("c") !== before)
  }

  @Test(arguments: ["/conversations", "/channels"])
  func `609.5 · 换账号时，前一个人的会话列表和服务说明来晚了：不显示，后来的人的还在`(path: String) async throws {
    let (server, _, session) = try await watch(signedIn: true)
    await server.delay(path)
    let late = Task { try await session.reload() }
    while await !server.holds { try await Task.sleep(for: .milliseconds(5)) }
    await server.give("one", "local:laowang")
    #expect(await session.run(signIn("one", "local:laowang"))["problem"] == nil)
    try await session.reload()
    await server.arrive()
    try await late.value
    #expect(session.account?.conversations.map(\.id) == ["of-local:laowang"])
    #expect(session.channels?.available.replyService == "for local:laowang")
  }

  @Test func `609.5 · 换账号没成功：原来的登录还在`() async throws {
    let (server, _, session) = try await watch(signedIn: true)
    #expect(await session.run(signIn("gone", "local:laowang"))["problem"] == "handoff_refused")
    #expect((session.holder?.user, await server.left) == ("local:xiaoyu", []))
    try await session.client.data("GET", "/x")
  }

  @Test func `609.7 · 服务器不同就拒绝，码不发出去；码不能用、没有网、存不下、不认识的要求，都说得出是哪一种`() async throws {
    let (server, box, session) = try await watch()
    #expect(await session.run(signIn("one", at: "https://other.example.com"))["problem"] == "other_server")
    #expect(await server.asked == [])
    #expect(await session.run(signIn("used"))["problem"] == "handoff_refused")
    await server.set(.off)
    #expect(await session.run(signIn("one"))["problem"] == "offline")
    await server.set(.on)
    await server.give("one", "local:xiaoyu")
    box.refuses = true
    #expect(await session.run(signIn("one"))["problem"] == "device")
    #expect((session.stage, session.report) == (.signedOut, ["version": "0.1.0"]))
    for strange: [String: Any] in [[:], ["do": "dance"], ["do": "sign_in", "code": 1]] {
      #expect(await session.run(Errand(strange))["problem"] == "app_outdated")
    }
  }

  @Test func `609.6 · 手机让它退出：什么都不留，也不说登录失效；停的是别的登录就不理`() async throws {
    let (server, box, session) = try await watch(signedIn: true)
    #expect(await session.run(Errand(["do": "sign_out", "login": "login-9"]))["user"] == "local:xiaoyu")
    // The phone has stopped it on the server already.
    await server.endLogin()
    #expect(await session.run(Errand(["do": "sign_out", "login": "login-0"])) == ["version": "0.1.0"])
    try await Task.sleep(for: .milliseconds(100))
    #expect((session.stage, session.expired, box.read("tokens")) == (.signedOut, false, nil))
    try await session.signIn(user: "xiaoyu", password: "right")
    #expect(await session.run(Errand(["do": "sign_out"])) == ["version": "0.1.0"])
  }
}
