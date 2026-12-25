import Foundation

/// Reminds of a break after continuous use (MOMO-US-013 AC3), by the rule of packages/wording/src/rest.ts. It only says
/// something and never stops anyone.
struct Rest {
  static let interval: TimeInterval = 120 * 60
  static let gap: TimeInterval = 30 * 60
  private var start: Date?
  private var last = Date.distantPast
  private var next = Date.distantFuture

  mutating func touch(_ now: Date) {
    // A long absence, or a clock that went backwards: a new stretch begins.
    if start == nil || now.timeIntervalSince(last) > Rest.gap || now < last {
      start = now
      next = now.addingTimeInterval(Rest.interval)
    }
    last = now
  }
  /// How many hours the stretch has run, when a reminder is due.
  mutating func due(_ now: Date) -> Int? {
    guard let start, now >= last, now.timeIntervalSince(last) <= Rest.gap, now >= next else { return nil }
    let passed = (now.timeIntervalSince(start) / Rest.interval).rounded(.down)
    next = start.addingTimeInterval((passed + 1) * Rest.interval)
    return Int(passed * Rest.interval / 3600)
  }
}
