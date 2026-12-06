// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "CalorieeKit",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "CalorieeKit", targets: ["CalorieeKit"]),
    ],
    targets: [
        .target(name: "CalorieeKit"),
        .testTarget(name: "CalorieeKitTests", dependencies: ["CalorieeKit"]),
    ]
)
