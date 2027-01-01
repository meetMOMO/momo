import Foundation

/// A time as the server writes it: `2026-12-24T08:00:00.000Z`, or the database's own `2026-12-24 08:00:00.12+00`.
func moment(_ text: String) -> Date? {
  var clean = text.replacing(" ", with: "T").replacing(/\.\d+/, with: "")
  if clean.contains(/T.*[+-]\d\d$/) { clean += ":00" }
  return try? Date(clean, strategy: .iso8601)
}

// The part of the published answers the watch uses (packages/contract/openapi.json). They only ever grow, so whatever
// else comes along is ignored, and a kind this app does not know is text like any other.
public struct Account: Decodable, Equatable, Sendable {
  public struct Agent: Decodable, Equatable, Sendable { public let name: String }
  public struct Place: Decodable, Equatable, Identifiable, Sendable {
    public let id: String
    public let created_at: String
    public let client: String?
    public let name: String?
    public var created: Date? { moment(created_at) }
  }
  public let user: String
  public let agreed: Bool?
  public let stopped: String?
  public let agent: Agent?
  public let onboarding: String
  public let conversations: [Place]
  /// Whether a new message would be taken. Before that there is something to read or to choose first.
  public var ready: Bool { onboarding != "pending" && agreed != false }
}
public struct Notice: Decodable, Sendable { public let staff: Bool }
public struct Created: Decodable, Sendable { public let id: String }

public struct Reply: Decodable, Equatable, Identifiable, Sendable {
  public let reply_id: String
  public let client_message_id: String
  public let input: String
  public let reply: String
  public let kind: String
  public let unsaved: Bool?
  public var id: String { reply_id }
  /// Anything else is a notice. It is shown in full and never read aloud.
  public var normal: Bool { kind == "normal" }
}
public struct Pending: Decodable, Equatable, Identifiable, Sendable {
  public let client_message_id: String
  public let state: String
  public let input: String
  public var id: String { client_message_id }
  public var working: Bool { state == "queued" || state == "processing" }
}
struct History: Decodable, Sendable {
  let cursor: Int
  let more: Bool
  let replies: [Reply]
  let pending: [Pending]
  let dataVersion: Int
}

public struct Channels: Decodable, Sendable {
  public struct Available: Decodable, Sendable {
    public let speech: Bool
    public let replyService: String?
    public let speechService: String?
  }
  public let available: Available
  public let speech: Bool
}
