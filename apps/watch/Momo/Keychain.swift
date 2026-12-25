import Foundation
import MomoCore
import Security

/// The watch's safe storage. It does not move to another watch and is in no backup, and is closed while the watch is
/// locked.
struct Keychain: Vault {
  private func query(_ name: String) -> [CFString: Any] {
    [kSecClass: kSecClassGenericPassword, kSecAttrService: "momo", kSecAttrAccount: name]
  }
  func read(_ name: String) -> Data? {
    var found: CFTypeRef?
    let status = SecItemCopyMatching(query(name).merging([kSecReturnData: true]) { $1 } as CFDictionary, &found)
    return status == errSecSuccess ? found as? Data : nil
  }
  func write(_ name: String, _ data: Data?) throws {
    guard let data else {
      let status = SecItemDelete(query(name) as CFDictionary)
      guard status == errSecSuccess || status == errSecItemNotFound else { throw Refused(status: status) }
      return
    }
    let values: [CFString: Any] = [
      kSecValueData: data, kSecAttrAccessible: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
    ]
    var status = SecItemUpdate(query(name) as CFDictionary, values as CFDictionary)
    if status == errSecItemNotFound { status = SecItemAdd(query(name).merging(values) { $1 } as CFDictionary, nil) }
    guard status == errSecSuccess else { throw Refused(status: status) }
  }
  struct Refused: Error { let status: OSStatus }

  /// The system keeps these when an app is removed. Installed again, perhaps by someone else, it starts from nothing.
  func forgetEarlierInstall() {
    guard !UserDefaults.standard.bool(forKey: "installed") else { return }
    SecItemDelete([kSecClass: kSecClassGenericPassword, kSecAttrService: "momo"] as CFDictionary)
    UserDefaults.standard.set(true, forKey: "installed")
  }
}
