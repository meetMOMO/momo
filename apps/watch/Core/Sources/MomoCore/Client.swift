import Foundation

/// `code` is one of the published ones, or `offline` when there was no answer at all. What a code this app does not
/// know means is said by `retry`.
public struct Failure: Error, Equatable, Sendable {
  public let code: String
  public let retry: Bool
  public init(_ code: String, retry: Bool) {
    self.code = code
    self.retry = retry
  }
  static let offline = Failure("offline", retry: true)
  static let busy = Failure("busy", retry: true)
  /// What to say about any error. One that is neither the server's nor the network's is the watch's own, such as a safe
  /// storage that refuses, and a button that then does nothing looks broken. Stopped on purpose is nothing to say.
  public static func told(_ error: any Error) -> Failure? {
    error is CancellationError ? nil : error as? Failure ?? Failure("device", retry: true)
  }
}

public struct Tokens: Codable, Equatable, Sendable {
  public let user: String
  public let access: String
  public let accessExpires: String
  public let refresh: String
  /// Which of the account's logins this is, so that the phone can stop it. A server before MOMO-US-609 does not say.
  public let login: String?
}

/// The system's safe storage. Only the login and what was typed but not sent are ever put there.
public protocol Vault: Sendable {
  func read(_ name: String) -> Data?
  func write(_ name: String, _ data: Data?) throws
}
extension Vault {
  func load<Value: Decodable>(_ name: String) -> Value? {
    read(name).flatMap { try? JSONDecoder().decode(Value.self, from: $0) }
  }
  func save(_ name: String, _ value: (some Encodable)?) throws {
    try write(name, value.map { try JSONEncoder().encode($0) })
  }
}

public enum Ended: Sendable { case signedOut, outdated }
/// Whose login the watch has, and which one. No token.
public struct Holder: Hashable, Sendable {
  public let user: String
  public let login: String?
}

/// Talks to /api/v1 (MOMO-US-602) the way the phone app does. Knows about tokens and error codes, and nothing about
/// screens.
public actor Client {
  public typealias Send = @Sendable (URLRequest) async throws -> (Data, URLResponse)
  static let tokensName = "tokens"

  private let base: URL
  private let app: String
  private let vault: any Vault
  private let send: Send
  private let now: @Sendable () -> Date
  private let ended: @Sendable (Ended) -> Void
  private var held: Tokens?
  private var opened = false
  private var exchange: Task<Tokens, any Error>?
  /// On the way out it is no news that the login is over.
  private var leaving = false

  /// `version` is the phone app's: Apple ships the two as one app, so the server counts them as one.
  public init(
    server: URL, version: String, vault: any Vault,
    send: @escaping Send = Client.network,
    now: @escaping @Sendable () -> Date = { Date() },
    ended: @escaping @Sendable (Ended) -> Void
  ) {
    base = server.appending(path: "api/v1")
    app = "ios/\(version)"
    self.vault = vault
    self.send = send
    self.now = now
    self.ended = ended
  }

  private static let session: URLSession = {
    // Nothing of a conversation is written to the watch, not even by the system's own cache.
    let settings = URLSessionConfiguration.ephemeral
    settings.urlCache = nil
    settings.httpCookieStorage = nil
    settings.timeoutIntervalForRequest = 20
    return URLSession(configuration: settings)
  }()
  public static let network: Send = { try await session.data(for: $0) }

  private var tokens: Tokens? {
    if !opened {
      held = vault.load(Client.tokensName)
      opened = true
    }
    return held
  }
  private func keep(_ next: Tokens) throws {
    // Stored first. Should the app die in between, the pair before is still good, because the new one was never used.
    try vault.save(Client.tokensName, next)
    held = next
    opened = true
  }

  private func ask(_ method: String, _ path: String, access: String? = nil, body: Data? = nil) async throws -> Data {
    guard let url = URL(string: base.absoluteString + path) else { throw Failure("invalid_request", retry: false) }
    var request = URLRequest(url: url)
    request.httpMethod = method
    request.setValue(app, forHTTPHeaderField: "X-Momo-App")
    if let access { request.setValue("Bearer \(access)", forHTTPHeaderField: "Authorization") }
    if let body {
      request.httpBody = body
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    }
    let data: Data
    let response: URLResponse
    do {
      (data, response) = try await send(request)
    } catch {
      if Task.isCancelled || error is CancellationError { throw CancellationError() }
      throw Failure.offline
    }
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    if (200..<300).contains(status) { return data }
    // Anything that is not our own answer came from something in between, such as a hotel's login page.
    struct Problem: Decodable {
      let error: String
      let retry: Bool?
    }
    guard let problem = try? JSONDecoder().decode(Problem.self, from: data) else { throw Failure.busy }
    if problem.error == "app_outdated" { ended(.outdated) }
    throw Failure(problem.error, retry: problem.retry ?? false)
  }

  /// One exchange at a time: a refresh token that is used twice ends the login. It runs in a task of its own, because a
  /// page that closes must not stop it half-way.
  private func renew(_ from: Tokens) async throws -> Tokens {
    if let exchange { return try await exchange.value }
    let task = Task { () throws -> Tokens in
      defer { exchange = nil }
      do {
        let body = try JSONEncoder().encode(["refresh": from.refresh])
        let next: Tokens = try Client.decode(try await ask("POST", "/login/refresh", body: body))
        try keep(next)
        return next
      } catch let failure as Failure where failure.code == "signed_out" {
        over()
        throw failure
      }
    }
    exchange = task
    return try await task.value
  }
  /// Also when the safe storage refuses: what is over must not be used again.
  private func forget() {
    try? vault.write(Client.tokensName, nil)
    (held, opened) = (nil, true)
  }
  private func over() {
    forget()
    if !leaving { ended(.signedOut) }
  }
  private func access() async throws -> Tokens {
    guard let tokens else { throw Failure("signed_out", retry: false) }
    // A little early, so that a request never starts with a token that is over when it arrives.
    let end = moment(tokens.accessExpires) ?? .distantPast
    return end.timeIntervalSince(now()) < 60 ? try await renew(tokens) : tokens
  }

  @discardableResult
  public func data(_ method: String, _ path: String, _ body: (some Encodable & Sendable)? = Never?.none) async throws -> Data {
    let body = try body.map { try JSONEncoder().encode($0) }
    let used = try await access()
    do {
      return try await ask(method, path, access: used.access, body: body)
    } catch let failure as Failure where failure.code == "signed_out" {
      // The watch's clock may be wrong, or another request already has the next pair.
      guard let tokens else { throw failure }
      let next = tokens.access == used.access ? try await renew(tokens) : tokens
      do {
        return try await ask(method, path, access: next.access, body: body)
      } catch let again as Failure where again.code == "signed_out" {
        if self.tokens != nil { over() }
        throw again
      }
    }
  }
  public func call<Value: Decodable & Sendable>(_ method: String, _ path: String, _ body: (some Encodable & Sendable)? = Never?.none) async throws -> Value {
    try Client.decode(try await data(method, path, body))
  }
  /// Without a login.
  public func open<Value: Decodable & Sendable>(_ method: String, _ path: String) async throws -> Value {
    try Client.decode(try await ask(method, path))
  }
  private static func decode<Value: Decodable>(_ data: Data) throws -> Value {
    do { return try JSONDecoder().decode(Value.self, from: data) } catch { throw Failure.busy }
  }

  public var holder: Holder? { tokens.map { Holder(user: $0.user, login: $0.login) } }
  /// Returns who that is, as the server writes the name.
  func login(user: String, password: String) async throws -> Holder {
    try await enter("/login", ["user": user, "password": password])
  }
  /// With a code the phone was given for this watch (MOMO-US-609). It works once.
  func login(code: String) async throws -> Holder {
    try await enter("/login/handoff", ["code": code])
  }
  private func enter(_ path: String, _ how: [String: String]) async throws -> Holder {
    let about = ["clientName": "Apple Watch", "timezone": TimeZone.current.identifier]
    let body = try JSONEncoder().encode(how.merging(about) { $1 })
    let next: Tokens = try Client.decode(try await ask("POST", path, body: body))
    // The one before is ended first. Forgotten here, it would stay good on the server with nobody using it.
    let replaces = tokens != nil
    if replaces { await logout() }
    do { try keep(next) } catch {
      if replaces { ended(.signedOut) }
      throw error
    }
    return Holder(user: next.user, login: next.login)
  }
  /// Leaving has to work without a connection too. The login itself then ends by itself.
  func logout() async {
    leaving = true
    defer { leaving = false }
    if tokens != nil { _ = try? await data("POST", "/logout") }
    forget()
  }
}
