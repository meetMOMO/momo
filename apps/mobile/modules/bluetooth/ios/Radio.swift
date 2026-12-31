import CoreBluetooth
import ExpoModulesCore

// The one connection to a display (MOMO-US-627). Everything here runs on `queue`, also what the system reports.
final class Radio: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
  let queue = DispatchQueue(label: "com.meetmomo.bluetooth")
  private let tell: (String, [String: Any?]) -> Void
  // From the moment it exists the system asks for permission, so it is made when the user first looks for a display.
  private var made: CBCentralManager?
  // Who waits to hear whether Bluetooth can be used.
  private var waiting: [() -> Void] = []
  private var service: CBUUID?
  private var found: [String: CBPeripheral] = [:]
  private var told: [String: String] = [:]
  private var link: Link?

  private final class Link {
    let key: String
    let peripheral: CBPeripheral
    let service: CBUUID
    let writes: CBUUID
    let notices: CBUUID
    var up = false
    var write: CBCharacteristic?
    // Whoever waits for the connection, or for the last part that was written.
    var connecting: Promise?
    var writing: Promise?
    // A part for which the system has no room yet.
    var part: Data?
    var flowing = false
    var limit: DispatchWorkItem?

    init(_ key: String, _ peripheral: CBPeripheral, _ uuids: [CBUUID], _ promise: Promise) {
      self.key = key
      self.peripheral = peripheral
      (service, writes, notices) = (uuids[0], uuids[1], uuids[2])
      connecting = promise
    }
  }

  init(tell: @escaping (String, [String: Any?]) -> Void) {
    self.tell = tell
  }

  static var permission: String {
    switch CBCentralManager.authorization {
    case .allowedAlways: return "granted"
    case .notDetermined: return "undetermined"
    default: return "denied"
    }
  }

  func ask(_ promise: Promise) {
    whenKnown { promise.resolve(Self.permission) }
  }

  func state(_ promise: Promise) {
    var answered = false
    let answer = { [weak self] in
      if answered { return }
      answered = true
      switch self?.made?.state {
      case .poweredOn: promise.resolve("on")
      case .unsupported: promise.resolve("unsupported")
      default: promise.resolve("off")
      }
    }
    whenKnown(answer)
    // While the system restarts its Bluetooth it says nothing.
    queue.asyncAfter(deadline: .now() + 5, execute: answer)
  }

  func start(_ service: String) throws {
    stop()
    let uuid = try Self.uuid(service)
    guard let central = made, central.state == .poweredOn else { throw Self.problem("Bluetooth is off") }
    self.service = uuid
    found = [:]
    told = [:]
    central.scanForPeripherals(withServices: [uuid])
  }

  func stop() {
    service = nil
    if let central = made, central.state == .poweredOn { central.stopScan() }
  }

  func connect(_ key: String, service: String, writes: String, notices: String, _ promise: Promise) {
    end("Another connection was asked for", asked: true)
    stop()
    // `found` is empty after Bluetooth was off or restarted. The system still knows the display by its key.
    guard let central = made, central.state == .poweredOn, let id = UUID(uuidString: key),
      let peripheral = found[key] ?? central.retrievePeripherals(withIdentifiers: [id]).first
    else { return promise.reject(Self.problem("This display is not there")) }
    guard let uuids = try? [service, writes, notices].map(Self.uuid) else {
      return promise.reject(Self.problem("Not a UUID"))
    }
    let next = Link(key, peripheral, uuids, promise)
    link = next
    peripheral.delegate = self
    // The system itself would try for ever.
    limit(next, 12, "The display does not answer")
    central.connect(peripheral)
  }

  func write(_ key: String, _ text: String, answered: Bool, _ promise: Promise) {
    guard let link, link.key == key, link.connecting == nil, link.writing == nil, let write = link.write,
      let part = Data(base64Encoded: text)
    else { return promise.reject(Self.problem("Nothing can be written now")) }
    // The system would leave a longer one out without a word.
    guard answered || part.count <= link.peripheral.maximumWriteValueLength(for: .withoutResponse) else {
      return promise.reject(Self.problem("The part is too long"))
    }
    link.writing = promise
    limit(link, 8, "The display does not take what is sent")
    if answered { return link.peripheral.writeValue(part, for: write, type: .withResponse) }
    link.part = part
    // Until something was sent this way the system may say that it has no room, and then never that it has.
    if !link.flowing || link.peripheral.canSendWriteWithoutResponse { flow(link) }
  }

  func disconnect(_ key: String) {
    if link?.key == key { end("Disconnected", asked: true) }
  }

  func close() {
    stop()
    end("The app is closing", asked: true)
    let left = waiting
    waiting = []
    for answer in left { answer() }
    made?.delegate = nil
    made = nil
  }

  // Every way a connection ends comes through here, so that nobody waits for ever.
  private func end(_ why: String, asked: Bool = false) {
    guard let link else { return }
    self.link = nil
    link.limit?.cancel()
    link.peripheral.delegate = nil
    if let central = made, central.state == .poweredOn { central.cancelPeripheralConnection(link.peripheral) }
    let ready = link.connecting == nil
    link.connecting?.reject(Self.problem(why))
    link.writing?.reject(Self.problem(why))
    if ready && !asked { tell("closed", ["key": link.key]) }
  }

  private func limit(_ link: Link, _ seconds: Double, _ why: String) {
    link.limit?.cancel()
    let over = DispatchWorkItem { [weak self, weak link] in
      if let link, self?.link === link { self?.end(why) }
    }
    link.limit = over
    queue.asyncAfter(deadline: .now() + seconds, execute: over)
  }

  private func flow(_ link: Link) {
    guard let part = link.part, let write = link.write else { return }
    link.part = nil
    link.flowing = true
    link.peripheral.writeValue(part, for: write, type: .withoutResponse)
    wrote(link)
  }

  private func wrote(_ link: Link, _ error: Error? = nil) {
    let promise = link.writing
    link.writing = nil
    link.limit?.cancel()
    if let error { promise?.reject(Self.problem(error.localizedDescription)) } else { promise?.resolve() }
  }

  private func whenKnown(_ answer: @escaping () -> Void) {
    // Without this the system shows a message of its own when Bluetooth is off. The page says it already.
    let central =
      made ?? CBCentralManager(delegate: self, queue: queue, options: [CBCentralManagerOptionShowPowerAlertKey: false])
    made = central
    if Self.known(central) { answer() } else { waiting.append(answer) }
  }

  // Before the user has answered the system may already say that this app is not allowed to.
  private static func known(_ central: CBCentralManager) -> Bool {
    switch central.state {
    case .unknown, .resetting: return false
    case .unauthorized: return CBCentralManager.authorization != .notDetermined
    default: return true
    }
  }

  private static func problem(_ why: String) -> Exception {
    Exception(name: "BluetoothException", description: why)
  }

  // CBUUID ends the app when the text is not one.
  private static func uuid(_ text: String) throws -> CBUUID {
    guard let uuid = UUID(uuidString: text) else { throw problem("Not a UUID") }
    return CBUUID(nsuuid: uuid)
  }

  // MARK: What the system reports

  func centralManagerDidUpdateState(_ central: CBCentralManager) {
    if central.state != .poweredOn {
      end("Bluetooth was switched off")
      // The system forgets them all.
      found = [:]
    }
    guard Self.known(central) else { return }
    let left = waiting
    waiting = []
    for answer in left { answer() }
  }

  func centralManager(
    _ central: CBCentralManager, didDiscover peripheral: CBPeripheral, advertisementData data: [String: Any],
    rssi: NSNumber
  ) {
    guard let service else { return }
    let key = peripheral.identifier.uuidString
    let name = data[CBAdvertisementDataLocalNameKey] as? String ?? peripheral.name ?? ""
    let about = (data[CBAdvertisementDataServiceDataKey] as? [CBUUID: Data])?[service]
    let id = about?.count == 8 ? about?.map { String(format: "%02x", $0) }.joined() : nil
    found[key] = peripheral
    let news = "\(name) \(id ?? "")"
    if told[key] == news { return }
    told[key] = news
    // 127 stands for a signal the system could not measure, not for a strong one.
    let strength = rssi.intValue == 127 ? -127 : rssi.intValue
    tell("found", ["key": key, "name": name, "rssi": strength, "id": id])
  }

  func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
    guard let link, link.peripheral === peripheral else { return }
    link.up = true
    peripheral.discoverServices([link.service])
  }

  func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
    if link?.peripheral === peripheral { end(error?.localizedDescription ?? "The display does not answer") }
  }

  func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
    // Of a display that is only just being connected, this is the end of the connection before.
    if let link, link.peripheral === peripheral, link.up {
      end(error?.localizedDescription ?? "The display ended the connection")
    }
  }

  func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
    guard let link, link.peripheral === peripheral else { return }
    guard let service = peripheral.services?.first(where: { $0.uuid == link.service }) else {
      return end("This is no display of Momo")
    }
    peripheral.discoverCharacteristics([link.writes, link.notices], for: service)
  }

  func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
    guard let link, link.peripheral === peripheral else { return }
    guard let write = service.characteristics?.first(where: { $0.uuid == link.writes }),
      let notice = service.characteristics?.first(where: { $0.uuid == link.notices })
    else { return end("This is no display of Momo") }
    link.write = write
    peripheral.setNotifyValue(true, for: notice)
  }

  func peripheral(
    _ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?
  ) {
    guard let link, link.peripheral === peripheral, let promise = link.connecting else { return }
    guard error == nil, characteristic.isNotifying else { return end("The display sends no notices") }
    link.limit?.cancel()
    link.connecting = nil
    promise.resolve()
  }

  func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
    guard let link, link.peripheral === peripheral, characteristic.uuid == link.notices, error == nil,
      let part = characteristic.value
    else { return }
    tell("part", ["key": link.key, "data": part.base64EncodedString()])
  }

  func peripheral(_ peripheral: CBPeripheral, didWriteValueFor characteristic: CBCharacteristic, error: Error?) {
    if let link, link.peripheral === peripheral { wrote(link, error) }
  }

  func peripheralIsReady(toSendWriteWithoutResponse peripheral: CBPeripheral) {
    if let link, link.peripheral === peripheral { flow(link) }
  }
}
