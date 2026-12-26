import Foundation

@objc public enum Kind: Int { case low, full }

struct Empty: LocalizedError { var errorDescription: String? { "it is empty" } }

@objc public class Battery: NSObject {
  @objc public static func level() -> Double { 0.5 }
  @objc public let name: String
  @objc public var kind: Kind = .low
  @objc public init(name: String) { self.name = name }
  @objc public func parts(_ of: [String], url: URL?) -> [String] { url.map { of + [$0.absoluteString] } ?? of }
  @objc public func bytes(_ of: Data) -> Data { Data(of.reversed()) }
  @objc public func owner() -> String? { nil }
  @objc public func older() -> Battery { Battery(name: "\(name), older") }
  @objc public func use(_ amount: Int) throws -> String {
    if amount > 1 { throw Empty() }
    return "used"
  }
  @objc public func spares() -> Spares { Spares(count: 3) }
}
