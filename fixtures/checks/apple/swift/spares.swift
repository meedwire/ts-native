import Foundation

@objc(Spares) public class Spares: NSObject {
  @objc public let count: Int
  @objc public init(count: Int) { self.count = count }
}
