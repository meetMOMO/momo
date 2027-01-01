import Foundation

@testable import MomoCore

final class Box: Vault, @unchecked Sendable {
  private let lock = NSLock()
  private var kept: [String: Data] = [:]
  struct Refused: Error {}
  /// The system's safe storage can say no.
  var refuses = false
  func read(_ name: String) -> Data? { lock.withLock { kept[name] } }
  func write(_ name: String, _ data: Data?) throws {
    if refuses { throw Refused() }
    lock.withLock { kept[name] = data }
  }
}

/// A server that keeps one conversation, and a network that can lose a request or only its answer.
actor Server {
  enum Network { case on, off, noAnswer }
  var network = Network.on
  var asked: [String] = []
  var pair = 0
  private var before = ""
  /// The access token that still counts.
  var valid = "access-0"
  var refreshable = "refresh-0"
  var turns: [(id: String, input: String, answered: Bool)] = []
  var dataVersion = 1
  var refusal: (status: Int, body: String)?
  var user = "local:xiaoyu"
  /// Whether the account has agreed to the notice as it is now.
  var agreed = true
  /// The codes phones were given, by whose they are.
  var codes: [String: String] = [:]
  /// Which login the last tokens belong to, and the access tokens that logged out.
  var login = 0
  var left: [String] = []
  /// The next answer to this path stays on its way until `arrive`.
  private var slow: String?
  private var late: CheckedContinuation<Void, Never>?
  var holds: Bool { late != nil }

  func set(_ network: Network) { self.network = network }
  func refuse(_ status: Int, _ body: String) { refusal = (status, body) }
  func agree(_ agreed: Bool) { self.agreed = agreed }
  func expire() { valid = "gone" }
  func endLogin() { (valid, refreshable) = ("gone", "gone") }
  func answer() { for i in turns.indices { turns[i].answered = true } }
  /// A conversation that has been going on for long. It is told in pages of 100.
  func fill(_ count: Int) { turns += (0..<count).map { ("old-\(dataVersion)-\($0)", "旧的", true) } }
  /// A message that arrived although its sender was told otherwise.
  func take(_ id: String, _ input: String) { turns.append((id, input, false)) }
  func erase() { (turns, dataVersion) = ([], dataVersion + 1) }
  func give(_ code: String, _ user: String) { codes[code] = user }
  func delay(_ path: String) { slow = path }
  func arrive() {
    late?.resume()
    late = nil
  }
  func count(_ what: String) -> Int { asked.filter { $0 == what }.count }

  private func tokens() -> [String: Any] {
    ["user": user, "login": "login-\(login)", "access": valid, "refresh": refreshable, "refreshExpires": "2027-01-24T08:00:00.000Z",
      "accessExpires": Date().addingTimeInterval(900).formatted(.iso8601.year().month().day().time(includingFractionalSeconds: true)) + "Z"]
  }
  func handle(_ request: URLRequest) async throws -> (Data, URLResponse) {
    let path = request.url!.path().replacingOccurrences(of: "/api/v1", with: "")
    let method = request.httpMethod!
    asked.append("\(method) \(path)")
    if network == .off { throw URLError(.notConnectedToInternet) }
    let (status, body) = reply(method, path, request)
    if network == .noAnswer, method == "POST", path.hasSuffix("/turns") { throw URLError(.networkConnectionLost) }
    if slow == path {
      slow = nil
      await withCheckedContinuation { late = $0 }
    }
    // Long enough for a second request to come meanwhile.
    try await Task.sleep(for: .milliseconds(20))
    return (body, HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!)
  }
  private func reply(_ method: String, _ path: String, _ request: URLRequest) -> (Int, Data) {
    func json(_ value: Any) -> Data { try! JSONSerialization.data(withJSONObject: value) }
    func fail(_ status: Int, _ code: String) -> (Int, Data) { (status, json(["error": code, "retry": code == "busy"])) }
    if let refusal {
      self.refusal = nil
      return (refusal.status, Data(refusal.body.utf8))
    }
    guard request.value(forHTTPHeaderField: "X-Momo-App") == "ios/0.1.0" else { return fail(400, "invalid_request") }
    let sent = request.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: String] } ?? [:]
    if path == "/login" { return sent["password"] == "right" ? (200, json(tokens())) : fail(403, "wrong_password") }
    if path == "/login/refresh" {
      guard sent["refresh"] == refreshable, refreshable != "gone" else { return fail(401, "signed_out") }
      pair += 1
      (valid, refreshable) = ("access-\(pair)", "refresh-\(pair)")
      return (200, json(tokens()))
    }
    if path == "/login/handoff" {
      guard let owner = codes.removeValue(forKey: sent["code"] ?? "") else { return fail(403, "handoff_refused") }
      (pair, login) = (pair + 1, login + 1)
      (user, before, valid, refreshable) = (owner, valid, "access-\(pair)", "refresh-\(pair)")
      return (200, json(tokens()))
    }
    let access = request.value(forHTTPHeaderField: "Authorization")?.replacingOccurrences(of: "Bearer ", with: "")
    // A login that was there before a new one still holds until it is left.
    if path == "/logout", let access, [before, valid].contains(access) {
      left.append(access)
      return (204, Data())
    }
    guard access == valid else { return fail(401, "signed_out") }
    if method == "POST", path.hasSuffix("/turns") {
      if !turns.contains(where: { $0.id == sent["client_message_id"] }) {
        turns.append((sent["client_message_id"]!, sent["input"]!, false))
      }
      return (202, json(["id": "t", "state": "queued"]))
    }
    if path.hasSuffix("/turns") {
      let after = Int(URLComponents(url: request.url!, resolvingAgainstBaseURL: false)!.queryItems![0].value!)!
      let done = turns.filter(\.answered)
      let page = done.dropFirst(after).prefix(100)
      let cursor = after + page.count
      return (200, json([
        "revision": 1, "cursor": cursor, "more": cursor < done.count, "dataVersion": dataVersion,
        "replies": page.map {
          ["reply_id": "r-\($0.id)", "client_message_id": $0.id, "input": $0.input, "reply": "嗯", "kind": "normal"]
        },
        "pending": turns.filter { !$0.answered }.map {
          ["client_message_id": $0.id, "state": "processing", "input": $0.input]
        }
      ] as [String: Any]))
    }
    if path == "/conversations" {
      let own: [String: Any] = ["id": "of-\(user)", "created_at": "2026-12-31T08:00:00.000Z"]
      return (200, json(["user": user, "agreed": agreed, "onboarding": "done", "conversations": [own]]))
    }
    if path == "/channels" {
      return (200, json(["speech": false, "available": ["speech": false, "replyService": "for \(user)"]] as [String: Any]))
    }
    return (204, Data())
  }
}
