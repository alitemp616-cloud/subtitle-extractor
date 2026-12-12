// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "SubtitleExtractor",
    platforms: [.macOS(.v14)],
    targets: [
        .executableTarget(name: "SubtitleExtractor", path: "Sources"),
        .testTarget(name: "SubtitleExtractorTests", dependencies: ["SubtitleExtractor"], path: "Tests"),
    ]
)
