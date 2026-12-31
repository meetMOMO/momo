import Foundation

/// What the app says, in the language of the watch. `node apps/watch/wording.mjs` writes the file from the words the
/// page and the phone use.
public struct Wording: Decodable, Sendable {
  public struct Notice: Decodable, Sendable { let unknown, staff, cases: String }
  public struct Titled: Decodable, Sendable { public let title, text: String }
  public struct Receivers: Decodable, Sendable { public let title, reply, speech, more: String }
  public struct Rest: Decodable, Sendable { public let text, dismiss: String }
  public struct Stopped: Decodable, Sendable {
    public let text: String
    public let appeal: Bool
  }

  public let account, password, login, loginFromPhone, loginIntro, say, elsewhere, skip, agree, appeal, recheck, resume, speak, quiet,
    logout: String
  public let expired, from, unsaved, unsent, reconnecting, removed, settings, retry, version: String
  public let conversations, newConversation, empty, sending, processing, paused, stop: String
  public let outdated: Titled
  public let receivers: Receivers
  public let rest: Rest
  let notice: Notice
  let failures, services, clients: [String: String]
  let stopped: [String: Stopped]

  public static let current = load(Locale.preferredLanguages.first ?? "en")
  static func load(_ language: String) -> Wording {
    // Part of the app, checked by a test for both languages. Without it there is nothing to show.
    let file = Bundle.module.url(forResource: "wording", withExtension: "json")!
    let table = try! JSONDecoder().decode([String: Wording].self, from: Data(contentsOf: file))
    return table[language.hasPrefix("zh") ? "zh-CN" : "en"]!
  }

  /// The line that is always there follows who can read along (MOMO-US-503).
  public func notice(staff: Bool?) -> String {
    staff.map { $0 ? notice.staff : notice.cases } ?? notice.unknown
  }
  /// Every code has its own sentence that says what to do. One this app does not know yet goes by `retry`.
  public func failed(_ failure: Failure) -> String {
    failures[failure.code] ?? failures[failure.retry ? "busy" : "refused"]!
  }
  /// Why no replies are written (MOMO-US-013, 510). A reason this app does not know yet counts as a pause.
  public func stopped(_ reason: String) -> Stopped { stopped[reason] ?? stopped["paused"]! }
  /// Who receives what is written, as the server says right now (MOMO-US-613).
  public func receivers(_ available: Channels.Available) -> [String] {
    func line(_ text: String, _ service: String?) -> String? {
      service.map { text.filled("service", services[$0] ?? services["external"]!) }
    }
    return [line(receivers.reply, available.replyService), line(receivers.speech, available.speechService)]
      .compactMap { $0 }
  }
  public func origin(_ place: Account.Place) -> String? {
    (place.name ?? place.client.flatMap { clients[$0] }).map { from.filled("name", $0) }
  }
}
extension String {
  public func filled(_ name: String, _ value: String) -> String { replacingOccurrences(of: "{\(name)}", with: value) }
}

/// A notice may name a number to call, and a tap calls it. A date or a year is none. The same rule as the phone's.
public func withPhones(_ text: String) -> AttributedString {
  let pattern = #"(?<![\d/.-])(?!\d{4}-\d\d-\d\d)\+?\d(?:[ -]?\d){2,14}(?![\d/.年月日-]| [年月日])"#
  var result = AttributedString()
  var from = text.startIndex
  let matches = (try? NSRegularExpression(pattern: pattern))?
    .matches(in: text, range: NSRange(text.startIndex..., in: text)) ?? []
  for match in matches {
    guard let range = Range(match.range, in: text) else { continue }
    result += AttributedString(text[from..<range.lowerBound])
    var number = AttributedString(text[range])
    number.link = URL(string: "tel:" + text[range].filter { $0 != " " && $0 != "-" })
    result += number
    from = range.upperBound
  }
  return result + AttributedString(text[from...])
}
