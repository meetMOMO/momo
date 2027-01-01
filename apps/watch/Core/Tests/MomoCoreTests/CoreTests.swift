import Foundation
import Testing

@testable import MomoCore

private let origin = URL(string: "https://momo.example.com")!

@MainActor private func signedIn() async throws -> (Server, Box, Session) {
  let (server, box) = (Server(), Box())
  let session = Session(server: origin, version: "0.1.0", vault: box) { try await server.handle($0) }
  try await session.signIn(user: " xiaoyu ", password: "right")
  return (server, box, session)
}
@MainActor private func chat(_ session: Session, _ box: Box) -> Conversation {
  Conversation(client: session.client, vault: box, user: "local:xiaoyu", id: "c")
}
/// What the login says about its end arrives a moment later.
@MainActor private func until(_ yes: () -> Bool) async throws {
  for _ in 0..<200 where !yes() { try await Task.sleep(for: .milliseconds(10)) }
  #expect(yes())
}

@MainActor @Suite("606 · 手表") struct CoreTests {
  @Test func `登录、发送、收到回复；口令不对时说得清`() async throws {
    let (server, box, session) = try await signedIn()
    #expect(session.stage == .signedIn)
    let chat = chat(session, box)
    await chat.read()
    chat.text = "今天下雨了"
    await chat.send()
    #expect((chat.text, chat.pending.map(\.input)) == ("", ["今天下雨了"]))
    await server.answer()
    await chat.read()
    #expect((chat.replies.map(\.reply), chat.pending.count) == (["嗯"], 0))
    await #expect(throws: Failure("wrong_password", retry: false)) {
      try await session.signIn(user: "xiaoyu", password: "wrong")
    }
  }

  @Test func `手表的安全存储拒绝保存：不算登录成功，说的是手表，不怪服务器`() async throws {
    let (server, box) = (Server(), Box())
    let session = Session(server: origin, version: "0.1.0", vault: box) { try await server.handle($0) }
    box.refuses = true
    do {
      try await session.signIn(user: "xiaoyu", password: "right")
      Issue.record("signed in")
    } catch { #expect(Failure.told(error) == Failure("device", retry: true)) }
    #expect(session.stage == .signedOut)
    #expect(Failure.told(CancellationError()) == nil)
    #expect(Wording.load("zh-CN").failed(Failure("device", retry: true)).contains("手表"))
  }

  @Test func `断网时字还在；应答丢了只留一条，不提示失败`() async throws {
    let (server, box, session) = try await signedIn()
    let first = chat(session, box)
    await first.read()
    await server.set(.off)
    first.text = "我快到了"
    await first.send()
    #expect((first.text, first.online, first.unsure) == ("我快到了", false, true))
    // The app was closed meanwhile. The text comes back under the number it had.
    let later = chat(session, box)
    #expect(later.text == "我快到了")
    await server.set(.on)
    await later.read()
    await server.set(.noAnswer)
    await later.send()
    #expect((later.text, later.problem) == ("", nil))
    #expect(later.pending.map(\.input) == ["我快到了"])
    #expect(await server.turns.count == 1)
  }

  @Test func `同一句再发一次还是一条，改了字就是新的一条`() async throws {
    let (server, box, session) = try await signedIn()
    let chat = chat(session, box)
    await chat.read()
    await server.refuse(503, #"{"error":"busy","retry":true}"#)
    chat.text = "你好"
    await chat.send()
    #expect((chat.text, chat.problem?.code) == ("你好", "busy"))
    await chat.send()
    #expect((chat.text, await server.turns.map(\.input)) == ("", ["你好"]))
    chat.text = "你好"
    await chat.send()
    #expect(await server.turns.map(\.input) == ["你好", "你好"])
  }

  @Test func `消息没被收下的原因一直写着，每次读取都不会抹掉；改了字、重发或其实已经送到才收起`() async throws {
    let (server, box, session) = try await signedIn()
    let chat = chat(session, box)
    await chat.read()
    let notice = Failure("notice_needed", retry: false)
    func refuse() async {
      await server.refuse(403, #"{"error":"notice_needed","retry":false}"#)
      await chat.send()
      await chat.read()
      await chat.read()
      #expect((chat.text, chat.problem) == ("你好", notice))
    }
    chat.text = "你好"
    await refuse()
    // A read that fails has a reason of its own, and goes with the next one that works.
    await server.refuse(503, #"{"error":"busy","retry":true}"#)
    await chat.read()
    await chat.read()
    #expect(chat.problem == notice)
    chat.text = "你好呀"
    #expect(chat.problem == nil)
    await server.refuse(503, #"{"error":"busy","retry":true}"#)
    await chat.read()
    #expect(chat.problem == .busy)
    await chat.read()
    #expect(chat.problem == nil)
    chat.text = "你好"
    await refuse()
    await chat.send()
    #expect((chat.text, chat.problem) == ("", nil))
    // It was said to have failed, and is there all the same.
    chat.text = "你好"
    await server.refuse(503, #"{"error":"busy","retry":true}"#)
    await chat.send()
    #expect(chat.problem == .busy)
    let draft: Draft = box.load(Draft.name)!
    await server.take(draft.retry!.client_message_id, "你好")
    await chat.read()
    #expect((chat.text, chat.problem) == ("", nil))
  }

  @Test func `在手机上同意了新的说明以后，手表不再叫人去同意；字还在，别的原因不动`() async throws {
    let (server, _, session) = try await signedIn()
    try await session.reload()
    let chat = session.conversation("c")
    await chat.read()
    chat.text = "你好"
    await server.agree(false)
    await server.refuse(403, #"{"error":"notice_needed","retry":false}"#)
    await chat.send()
    try await session.reload()
    #expect(chat.problem?.code == "notice_needed")
    await server.agree(true)
    try await session.reload()
    #expect(session.conversation("c") === chat)
    #expect((chat.problem, chat.text, chat.ready) == (nil, "你好", true))
    await server.refuse(413, #"{"error":"too_long","retry":false}"#)
    await chat.send()
    try await session.reload()
    #expect(chat.problem?.code == "too_long")
  }

  @Test func `连不上时的说法在重新连上以后收起，没发出去的字还在`() async throws {
    let (server, box, session) = try await signedIn()
    let chat = chat(session, box)
    await chat.read()
    await server.set(.off)
    chat.text = "我快到了"
    await chat.send()
    #expect((chat.problem, chat.online) == (.offline, false))
    await server.set(.on)
    await chat.read()
    #expect((chat.problem, chat.online, chat.unsure, chat.text) == (nil, true, true, "我快到了"))
  }

  @Test func `消息没被收下以后，不会因此多问服务器`() async throws {
    let (server, box, session) = try await signedIn()
    let chat = chat(session, box)
    await chat.read()
    chat.text = "你好"
    await server.refuse(403, #"{"error":"notice_needed","retry":false}"#)
    await chat.send()
    let before = await server.count("GET /conversations/c/turns")
    let following = Task { await chat.follow() }
    // After a failed look it asks again in three seconds, otherwise in fifteen.
    try await Task.sleep(for: .seconds(4))
    following.cancel()
    #expect(await server.count("GET /conversations/c/turns") == before + 1)
  }

  @Test func `说明更新了还没同意，或者还没看过首次说明，就不自己打开会话；去哪里同意，手表有自己的说法`() throws {
    func account(_ rest: String) throws -> Account {
      try JSONDecoder().decode(Account.self, from: Data(#"{"user":"local:xiaoyu","conversations":[],\#(rest)}"#.utf8))
    }
    #expect(try !account(#""onboarding":"done","agreed":false"#).ready)
    #expect(try !account(#""onboarding":"pending","agreed":true"#).ready)
    #expect(try account(#""onboarding":"done","agreed":true"#).ready)
    // An older server does not say.
    #expect(try account(#""onboarding":"done""#).ready)
    for (language, places) in [("zh-CN", ["手机", "网页"]), ("en", ["phone", "web page"])] {
      let words = Wording.load(language)
      let said = words.failed(Failure("notice_needed", retry: false))
      #expect(said == words.agree)
      for place in places { #expect(said.contains(place)) }
    }
  }

  @Test func `别处删了内容，手表上的马上清掉；没发出去的字不会漏给别的会话和别的账号`() async throws {
    let (server, box, session) = try await signedIn()
    let chat = chat(session, box)
    await chat.read()
    chat.text = "住在苏州"
    await chat.send()
    await server.answer()
    await chat.read()
    chat.text = "打了一半"
    #expect(Conversation(client: session.client, vault: box, user: "local:xiaoyu", id: "other").text == "")
    #expect(Conversation(client: session.client, vault: box, user: "local:someone", id: "c").text == "")
    await server.erase()
    await chat.read()
    #expect((chat.replies.count, chat.text, box.read("draft")) == (0, "", nil))
  }

  @Test func `开着时来的才算新回复：很长的会话分几页读完不算，删了东西重新读也不算`() async throws {
    let (server, box, session) = try await signedIn()
    await server.fill(250)
    let chat = chat(session, box)
    await chat.read()
    #expect((chat.replies.count, chat.arrived.count) == (250, 0))
    chat.text = "今天下雨了"
    await chat.send()
    await server.answer()
    await chat.read()
    #expect(chat.arrived.map(\.input) == ["今天下雨了"])
    await chat.read()
    #expect(chat.arrived.isEmpty)
    await server.erase()
    await server.fill(120)
    await chat.read()
    #expect((chat.replies.count, chat.arrived.count) == (120, 0))
  }

  @Test func `令牌过期：几个请求一起来也只换一次`() async throws {
    let (server, _, session) = try await signedIn()
    await server.expire()
    async let a: Void = _ = try session.client.data("PUT", "/a")
    async let b: Void = _ = try session.client.data("PUT", "/b")
    async let c: Void = _ = try session.client.data("PUT", "/c")
    _ = try await (a, b, c)
    #expect(await server.count("POST /login/refresh") == 1)
    #expect(session.stage == .signedIn)
  }

  @Test func `登录在别处结束：回到登录页并说明原因，字还在；自己退出就什么都不留`() async throws {
    let (server, box, session) = try await signedIn()
    let chat = chat(session, box)
    await chat.read()
    chat.text = "还没发"
    await server.endLogin()
    await chat.read()
    try await until { session.stage == .signedOut }
    #expect((session.expired, box.read("tokens")) == (true, nil))
    #expect(box.read("draft") != nil)
    await session.signOut()
    #expect((session.expired, box.read("draft")) == (false, nil))
  }

  @Test func `版本太旧时只显示去更新；中间的网络插话不算登录失效`() async throws {
    let (server, _, session) = try await signedIn()
    await server.refuse(200, "<html>请先登录酒店网络</html>")
    await #expect(throws: Failure.busy) { let _: Created = try await session.client.call("GET", "/x") }
    await server.refuse(401, "<html>")
    await #expect(throws: Failure.busy) { try await session.client.data("GET", "/x") }
    #expect(session.stage == .signedIn)
    await server.refuse(426, #"{"error":"app_outdated","retry":false}"#)
    await #expect(throws: Failure.self) { try await session.client.data("GET", "/x") }
    try await until { session.stage == .outdated }
  }

  @Test func `连续用满 2 小时提醒一次，离开半小时重新算`() {
    var rest = Rest()
    let start = Date(timeIntervalSince1970: 1_800_000_000)
    func at(_ minutes: Double) -> Date { start.addingTimeInterval(minutes * 60) }
    var said: [Int] = []
    for minute in stride(from: 0.0, through: 250, by: 10) {
      if let hours = rest.due(at(minute)) { said.append(hours) }
      rest.touch(at(minute))
    }
    #expect(said == [2, 4])
    rest.touch(at(290))
    #expect(rest.due(at(300)) == nil)
  }

  @Test func `提示里的电话能点，日期和年份不能`() {
    let text = withPhones("请拨打 12356 或 400-161-9995，2026 年 12 月 25 日核对。")
    #expect(text.runs.compactMap(\.link?.absoluteString) == ["tel:12356", "tel:4001619995"])
    #expect(String(text.characters) == "请拨打 12356 或 400-161-9995，2026 年 12 月 25 日核对。")
  }

  @Test func `两种语言的文案都在，常驻说明跟着工作人员能不能看变`() {
    for language in ["zh-Hans-CN", "en-GB"] {
      let words = Wording.load(language)
      #expect(Set([words.notice(staff: nil), words.notice(staff: true), words.notice(staff: false)]).count == 3)
      #expect(words.failed(Failure("offline", retry: true)) != words.failed(Failure("new one", retry: true)))
      #expect(words.failed(Failure("new one", retry: true)) != words.failed(Failure("new one", retry: false)))
    }
  }

  @Test func `停止回复时说清原因，能申诉的才提申诉，不认识的原因当作暂停`() {
    for language in ["zh-CN", "en"] {
      let words = Wording.load(language)
      let reasons = ["minor", "suspended", "paused"].map(words.stopped)
      #expect(Set(reasons.map(\.text)).count == 3)
      #expect(reasons.map(\.appeal) == [true, true, false])
      #expect(words.stopped("new one").text == reasons[2].text)
    }
  }

  @Test func `两种写法的时间都认得`() {
    let time = Date(timeIntervalSince1970: 1_798_185_600)
    for text in ["2026-12-25T08:00:00.000Z", "2026-12-25 08:00:00+00", "2026-12-25 08:00:00.91185+00", "2026-12-25 16:00:00.5+08"] {
      #expect(moment(text) == time, "\(text)")
    }
    #expect(moment("昨天") == nil)
  }

  @Test func `不知道自己多长的声音，补上真正的长度`() {
    func le(_ value: UInt32) -> Data { withUnsafeBytes(of: value.littleEndian) { Data($0) } }
    let head = Data("RIFF".utf8) + le(0xffff_ffff) + Data("WAVEfmt ".utf8) + le(16) + Data(count: 16)
    for unknown: UInt32 in [0, 0xffff_ffff] {
      let whole = completeWave(head + Data("data".utf8) + le(unknown) + Data(count: 100))
      #expect(whole[40..<44].elementsEqual(le(100)))
      #expect(whole[4..<8].elementsEqual(le(UInt32(whole.count - 8))))
    }
    let known = head + Data("data".utf8) + le(100) + Data(count: 100)
    #expect(completeWave(known) == known)
  }
}
