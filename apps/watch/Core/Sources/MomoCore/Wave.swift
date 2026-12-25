import Foundation

/// A sound that was written while it was being made does not know its own length: the header says zero, or as much as
/// possible. The system's player wants the real one.
func completeWave(_ sound: Data) -> Data {
  var data = Data(sound)
  func number(_ at: Int) -> Int { (0..<4).reduce(0) { $0 | Int(data[at + $1]) << (8 * $1) } }
  func write(_ value: Int, _ at: Int) { for i in 0..<4 { data[at + i] = UInt8(truncatingIfNeeded: value >> (8 * i)) } }
  guard data.count > 12, data.prefix(4).elementsEqual("RIFF".utf8) else { return data }
  var at = 12
  while at + 8 <= data.count {
    let size = number(at + 4)
    if data[at..<at + 4].elementsEqual("data".utf8) {
      let left = data.count - at - 8
      if size == 0 || size > left {
        write(left, at + 4)
        write(data.count - 8, 4)
      }
      break
    }
    at += 8 + size + size % 2
  }
  return data
}
