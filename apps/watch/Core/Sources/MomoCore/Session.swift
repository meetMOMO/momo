import Foundation
import Observation

/// What the whole app shares: the login, the account, and which stage it is in (MOMO-US-606).
@MainActor @Observable
public final class Session {
  public enum Stage: Sendable { case signedOut, signedIn, outdated }
  public private(set) var stage: Stage
  /// The login ended by itself, so the login page says why.
  public private(set) var expired = false
  /// Who is signed in, if anyone.
  public private(set) var holder: Holder?
  public private(set) var account: Account?
  public private(set) var channels: Channels?
  /// Whether staff can read along at the moment (MOMO-US-503). Unknown until the server has said so.
  public private(set) var staff: Bool?
  /// Hours of use without a break, when it is time to say so (MOMO-US-013).
  public private(set) var restHours: Int?
  public let client: Client
  let server: URL
  let version: String
  private let vault: any Vault
  private var rest = Rest()
  private var open: Conversation?
  /// What the phone asked for last. One thing at a time.
  var errand: Task<Void, Never>?

  public init(server: URL, version: String, vault: any Vault, send: @escaping Client.Send = Client.network) {
    self.vault = vault
    self.server = server
    self.version = version
    let relay = Relay()
    client = Client(server: server, version: version, vault: vault, send: send) { why in
      Task { @MainActor in await relay.session?.end(why) }
    }
    let tokens: Tokens? = vault.load(Client.tokensName)
    stage = tokens == nil ? .signedOut : .signedIn
    holder = tokens.map { Holder(user: $0.user, login: $0.login) }
    relay.session = self
  }
  /// The client is made before the session it reports to.
  @MainActor private final class Relay { weak var session: Session? }
  private func end(_ why: Ended) async {
    guard why == .signedOut else { return stage = .outdated }
    // The phone may have signed the watch in again meanwhile.
    guard await client.holder == nil else { return }
    (stage, expired, holder, open) = (.signedOut, true, nil, nil)
  }

  public func askNotice() async {
    let notice: Notice? = try? await client.open("GET", "/notice")
    // What was true a while ago may not be now.
    staff = notice?.staff
  }
  public func reload() async throws {
    let account: Account = try await client.call("GET", "/conversations")
    // Somebody else may have signed in while an answer was on its way (MOMO-US-609).
    guard account.user == holder?.user else { return }
    self.account = account
    if account.agreed == true { open?.agreed() }
    let channels: Channels = try await client.call("GET", "/channels")
    if account.user == holder?.user { self.channels = channels }
  }
  public func signIn(user: String, password: String) async throws {
    enter(try await client.login(user: user.trimmingCharacters(in: .whitespaces), password: password))
  }
  func enter(_ next: Holder) {
    // Someone else's draft is none of this account's business.
    if let draft: Draft = vault.load(Draft.name), draft.user != next.user { try? vault.write(Draft.name, nil) }
    if let holder, holder.user != next.user { (rest, restHours) = (Rest(), nil) }
    (stage, expired, holder, account, channels, open) = (.signedIn, false, next, nil, nil, nil)
  }
  public func signOut() async {
    await client.logout()
    try? vault.write(Draft.name, nil)
    (stage, expired, holder, account, channels, open) = (.signedOut, false, nil, nil, nil, nil)
    (rest, restHours) = (Rest(), nil)
  }
  /// Chats with nothing remembered. What may be remembered is explained and chosen on the phone or the page, never here.
  public func skipOnboarding() async throws {
    do { try await client.data("POST", "/onboarding", ["action": "skip"]) } catch let failure as Failure {
      // Decided somewhere else meanwhile.
      if failure.code != "changed" { throw failure }
    }
    try await reload()
  }
  public func start() async throws -> String {
    let created: Created = try await client.call("POST", "/conversations")
    try await reload()
    return created.id
  }
  /// The same one when a page is opened again, so that what it shows is there at once.
  public func conversation(_ id: String) -> Conversation {
    if let open, open.id == id { return open }
    let next = Conversation(client: client, vault: vault, user: account?.user ?? "", id: id)
    open = next
    return next
  }

  /// The sound of a reply. Only when the user turned reading aloud on, which also says who receives the text.
  public func sound(of reply: Reply) async throws -> Data {
    let ticket: Created = try await client.call("POST", "/speech/\(reply.reply_id)")
    return completeWave(try await client.data("GET", "/audio/\(ticket.id)"))
  }

  /// The user did something, or a minute has passed with the app in front.
  public func active(touched: Bool = true, now: Date = Date()) {
    guard stage == .signedIn else { return }
    if let hours = rest.due(now) { restHours = hours }
    if touched { rest.touch(now) }
  }
  public func rested() { restHours = nil }
}
