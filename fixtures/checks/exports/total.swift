import Darwin
import Foundation
import Total

var failed = 0
func check(_ what: String, _ isRight: Bool) {
  if !isRight { failed += 1; print("FAILED \(what)") }
}
func bytesInUse() -> Int { var now = malloc_statistics_t(); malloc_zone_statistics(nil, &now); return now.size_in_use }

check("total", Total.total([10, 20.5]) == 30.5 && Total.total([]) == 0)
let sum: Int32 = Total.whole(-5, 7, 0.5)
check("whole", sum == 3)
check("boolean", Total.isEven(4) && !Total.isEven(3))
check("text", Total.greeting("João 🎉") == "Olá, João 🎉!" && Total.greeting("a", 2) == "Olá, a!Olá, a!")
check("zero in a text", Total.greeting("a\0b") == "Olá, a\0b!" && Total.greeting("") == "Olá, !")
check("text or nothing", Total.first(["ção", "b"]) == "ção" && Total.first([]) == nil && Total.first([""]) == "")
check("texts", Total.initials(["ana", "", "bia"]) == ["a", "", "b"] && Total.initials(nil) == ["nobody"] && Total.initials([]) == [])
check("bytes", Total.reversed([0, 1, 255]) == [255, 1, 0] && Total.reversed([]) == [])
check("number or nothing", Total.half(3) == 1.5 && Total.half(nil) == nil)
check("boolean or nothing", Total.opposite(true) == false && Total.opposite(nil) == nil)
check("numbers", Total.doubled([1, 2.5]) == [2, 5] && Total.doubled([]) == [])
check("more than the registers", Total.many("a", "bb", "", "dd", 5, "ff", true) == "a|bb||dd|5|ff|true")
check("C", Total.total_raw(-2, 5) == 3)
check("runs once", Total.log().first == "ready")
check("timers", Total.waitForTimer != nil)
do {
  let value: Double = try Total.parse("12.5")
  check("throws, without an error", value == 12.5)
  _ = try Total.parse("ção")
  check("throws", false)
} catch { check("the error", "\(error)" == "não é um número: ção") }
do { _ = try Total.parseNames(""); check("throws a list", false) } catch { check("the error of a list", "\(error)" == "vazio") }
check("a list that could throw", (try? Total.parseNames("a,b")) == ["a", "b"])

// What Swift lends and what it gets is given back. The first turns only fill what is kept for good.
func turn() {
  autoreleasepool {
    _ = Total.total([1, 2, 3]); _ = Total.greeting("João", 3); _ = Total.initials(["ana", "bia"]); _ = Total.reversed([1, 2, 3]); _ = Total.doubled([1, 2]); _ = Total.half(2)
    _ = try? Total.parse("x"); _ = Total.first(["a"])
  }
}
let turns = CommandLine.arguments.count > 1 ? Int(CommandLine.arguments[1])! : 20_000
for _ in 0..<turns { turn() }
let before = bytesInUse()
for _ in 0..<turns { turn() }
print("MEMORY \((bytesInUse() - before) / turns) bytes a turn")
let start = clock_gettime_nsec_np(CLOCK_UPTIME_RAW)
for at in 0..<1_000_000 { _ = Total.isEven(Double(at)) }
print("CALL \((clock_gettime_nsec_np(CLOCK_UPTIME_RAW) - start) / 1_000_000) ns")
print(failed == 0 ? "TOTAL_DONE" : "TOTAL_FAILED \(failed)")
