// swift-tools-version: 6.0
import PackageDescription

// Everything the watch app does except its screens (MOMO-US-606), so that `swift test` can check it on a Mac.
let package = Package(
  name: "MomoCore",
  platforms: [.watchOS(.v11), .macOS(.v15)],
  products: [.library(name: "MomoCore", targets: ["MomoCore"])],
  targets: [
    .target(name: "MomoCore", resources: [.process("Resources")]),
    .testTarget(name: "MomoCoreTests", dependencies: ["MomoCore"])
  ]
)
