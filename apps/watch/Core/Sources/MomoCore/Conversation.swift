import Foundation
import Observation

/// What was typed and not sent. The user and the conversation say whose it is.
struct Draft: Codable, Equatable, Sendable {
  struct Message: Codable, Equatable, Sendable {
    let client_message_id: String
    let input: String
  }
  static let name = "draft"
  var user: String
  var conversation: String
  var text = ""
  var dataVersion: Int?
  var retry: Message?
}

/// One conversation as it is shown (MOMO-US-606). What was said lives in memory only and is read again from the server.
@MainActor @Observable
public final class Conversation {
  public let id: String
  public private(set) var replies: [Reply] = []
  /// The ones that just came, after all from before were read. Each page that is read says it anew.
  public private(set) var arrived: [Reply] = []
  public private(set) var pending: [Pending] = []
  /// Unknown until the first answer. When it changes something was deleted, and nothing that is shown may stay.
  public private(set) var dataVersion: Int?
  public private(set) var sending = false
  public private(set) var online = true
  public private(set) var removed = false
  /// Why the last message was not taken. Kept until the text changes, goes out again or turns out to have arrived, or
  /// until the reason is gone.
  private var refused: Failure?
  /// Why the last look at the conversation failed. The next one that works ends it.
  private var missed: Failure?
  public var problem: Failure? { refused ?? missed }
  /// It went out before and nobody knows whether it arrived.
  public var unsure: Bool { draft.retry != nil }
  public var text: String {
    get { draft.text }
    set {
      guard !sending, newValue != draft.text else { return }
      refused = nil
      keep { [dataVersion] in
        $0.text = newValue
        $0.dataVersion = dataVersion ?? $0.dataVersion
      }
    }
  }
  public var ready: Bool { dataVersion != nil && !sending && !blank }
  private var blank: Bool { draft.text.allSatisfy(\.isWhitespace) }

  private let client: Client
  private let vault: any Vault
  private var draft: Draft
  private var cursor = 0
  /// Whether everything from before is here.
  private var whole = false
  private var reading: Task<Void, Never>?
  private var again = false

  public init(client: Client, vault: any Vault, user: String, id: String) {
    self.client = client
    self.vault = vault
    self.id = id
    let kept: Draft? = vault.load(Draft.name)
    draft = kept.flatMap { $0.user == user && $0.conversation == id ? $0 : nil } ?? Draft(user: user, conversation: id)
  }

  private func keep(_ change: (inout Draft) -> Void) {
    change(&draft)
    if draft.text.isEmpty { (draft.retry, refused) = (nil, nil) }
    try? vault.save(Draft.name, draft.text.isEmpty ? nil : draft)
  }

  /// Whoever asks while it is being read gets an answer that is not older than the question.
  public func read() async {
    if let reading {
      again = true
      return await reading.value
    }
    let task = Task {
      repeat {
        again = false
        do { try await readPage() } catch { failed(error) }
      } while again
      reading = nil
    }
    reading = task
    await task.value
  }
  private func readPage() async throws {
    let page: History = try await client.call("GET", "/conversations/\(id)/turns?after=\(cursor)")
    if let dataVersion, dataVersion != page.dataVersion {
      (cursor, whole) = (0, false)
      (replies, arrived, pending) = ([], [], [])
      self.dataVersion = page.dataVersion
      again = true
      return
    }
    cursor = page.cursor
    let known = Set(replies.map(\.reply_id))
    let fresh = page.replies.filter { !known.contains($0.reply_id) }
    replies += fresh
    arrived = whole ? fresh : []
    whole = !page.more
    pending = page.pending
    dataVersion = page.dataVersion
    online = true
    missed = nil
    // That one is over as soon as anything gets through.
    if refused?.code == Failure.offline.code { refused = nil }
    settleDraft(page)
    if page.more { again = true }
  }
  /// A request can reach the server even if its answer was lost. Found there, it was sent after all.
  private func settleDraft(_ page: History) {
    guard !draft.text.isEmpty else { return }
    if let version = draft.dataVersion, version != page.dataVersion { return keep { $0.text = "" } }
    if let retry = draft.retry,
      page.pending.contains(where: { $0.client_message_id == retry.client_message_id })
        || page.replies.contains(where: { $0.client_message_id == retry.client_message_id })
    {
      keep {
        $0.retry = nil
        if $0.text == retry.input { $0.text = "" }
      }
    }
    if draft.dataVersion != page.dataVersion { keep { $0.dataVersion = page.dataVersion } }
  }
  /// The notice was read and agreed to somewhere else. The text is still here to be sent again.
  func agreed() {
    if refused?.code == "notice_needed" { refused = nil }
  }
  private func failed(_ error: any Error, sending: Bool = false) {
    guard let failure = Failure.told(error) else { return }
    switch failure.code {
    case "not_found":
      (replies, arrived, pending, removed) = ([], [], [], true)
      keep { $0.text = "" }
    case "offline": online = false
    default: if sending { refused = failure } else { missed = failure }
    }
  }

  public func send() async {
    guard ready else { return }
    // The same text goes out again under the same number, so it is never kept twice.
    let message =
      draft.retry.flatMap { $0.input == draft.text ? $0 : nil }
      ?? Draft.Message(client_message_id: UUID().uuidString.lowercased(), input: draft.text)
    keep { $0.retry = message }
    sending = true
    (refused, missed) = (nil, nil)
    defer { sending = false }
    do {
      try await client.data("POST", "/conversations/\(id)/turns", message)
      keep { $0.text = "" }
      await read()
    } catch {
      failed(error, sending: true)
      // Nobody knows whether it arrived. The history does.
      guard let failure = Failure.told(error), !removed else { return }
      guard failure.retry else { return keep { $0.retry = nil } }
      await read()
      if !draft.text.isEmpty { refused = failure }
    }
  }
  public func cancel(_ turn: Pending) async {
    await change("DELETE", "/conversations/\(id)/turns/\(turn.id)")
  }
  /// Only when the user asks: generating may cost money.
  public func resume(_ turn: Pending) async {
    await change("POST", "/conversations/\(id)/turns/\(turn.id)/resume")
  }
  private func change(_ method: String, _ path: String) async {
    do {
      try await client.data(method, path)
      await read()
    } catch { failed(error) }
  }

  /// Runs while the page is in front. A watch reaches the network through the phone, where a stream that stays open is
  /// held back or cut, so this asks: often while an answer is awaited, seldom otherwise.
  public func follow() async {
    var asked = 0
    while !Task.isCancelled, !removed {
      await read()
      asked = pending.contains(where: \.working) ? asked + 1 : 0
      let seconds = !online || missed != nil ? 3 : asked == 0 ? 15 : asked < 15 ? 1 : 3
      for _ in 0..<seconds {
        do { try await Task.sleep(for: .seconds(1)) } catch { return }
        // Something was sent meanwhile.
        if asked == 0, pending.contains(where: \.working) { break }
      }
    }
  }
}
