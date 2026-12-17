// swift-tools-version: 5.9
import PackageDescription

let package = Package(
  name: "SiriCaptureCore",
  platforms: [.iOS(.v16), .macOS(.v13)],
  targets: [
    .target(name: "SiriCaptureCore"),
    .testTarget(name: "SiriCaptureCoreTests", dependencies: ["SiriCaptureCore"]),
  ]
)
