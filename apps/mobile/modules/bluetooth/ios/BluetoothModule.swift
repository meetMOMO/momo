import CoreBluetooth
import ExpoModulesCore

public final class BluetoothModule: Module {
  private lazy var radio = Radio { [weak self] event, data in self?.sendEvent(event, data) }

  public func definition() -> ModuleDefinition {
    Name("MomoBluetooth")
    Events("found", "failed", "part", "closed")

    // Looking at the permission asks for nothing.
    AsyncFunction("permission") { () -> String in Radio.permission }
    AsyncFunction("ask") { (promise: Promise) in self.radio.ask(promise) }.runOnQueue(radio.queue)
    AsyncFunction("state") { (promise: Promise) in self.radio.state(promise) }.runOnQueue(radio.queue)
    AsyncFunction("start") { (service: String) in try self.radio.start(service) }.runOnQueue(radio.queue)
    AsyncFunction("stop") { self.radio.stop() }.runOnQueue(radio.queue)
    AsyncFunction("connect") { (key: String, service: String, writes: String, notices: String, promise: Promise) in
      self.radio.connect(key, service: service, writes: writes, notices: notices, promise)
    }
    .runOnQueue(radio.queue)
    AsyncFunction("write") { (key: String, data: String, answered: Bool, promise: Promise) in
      self.radio.write(key, data, answered: answered, promise)
    }
    .runOnQueue(radio.queue)
    AsyncFunction("disconnect") { (key: String) in self.radio.disconnect(key) }.runOnQueue(radio.queue)
    // The app is closing or its JavaScript starts over. No connection may stay.
    OnDestroy { self.radio.queue.sync { self.radio.close() } }
  }
}
