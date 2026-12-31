import ExpoModulesCore

public final class WatchModule: Module {
  private lazy var link = Link { [weak self] state in self?.sendEvent("change", state) }

  public func definition() -> ModuleDefinition {
    Name("MomoWatch")
    Events("change")

    AsyncFunction("state") { (promise: Promise) in self.link.state { promise.resolve($0) } }
      .runOnQueue(.main)
    AsyncFunction("send") { (message: [String: String], promise: Promise) in
      self.link.send(message) { promise.resolve($0) }
    }
    .runOnQueue(.main)
  }
}
