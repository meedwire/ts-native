package check

import com.example.Total

private var failed = 0
private fun check(what: String, isRight: Boolean) { if (!isRight) { failed += 1; println("FAILED $what") } }
private fun said(run: () -> Unit): String { try { run() } catch (error: RuntimeException) { return error.message ?: "" }; return "nothing" }
private fun use() = Runtime.getRuntime().let { System.gc(); it.totalMemory() - it.freeMemory() } to android.os.Debug.getNativeHeapAllocatedSize()

fun main() {
  check("total", Total.total(doubleArrayOf(10.0, 20.5)) == 30.5 && Total.total(doubleArrayOf()) == 0.0)
  val sum: Int = Total.whole(-5, 7u, 0.5f)
  check("whole", sum == 3)
  check("not whole", said { Total.broken() } == "Total.broken answered 1.5, which is not an Int")
  check("boolean", Total.isEven(4.0) && !Total.isEven(3.0))
  check("text", Total.greeting("João 🎉") == "Olá, João 🎉!" && Total.greeting("a", 2.0) == "Olá, a!Olá, a!" && Total.greeting("a\u0000b") == "Olá, a\u0000b!" && Total.greeting("") == "Olá, !")
  check("text or nothing", Total.first(listOf("ção", "b")) == "ção" && Total.first(listOf()) == null && Total.first(listOf("")) == "")
  check("texts", Total.initials(listOf("ana", "", "bia")) == listOf("a", "", "b") && Total.initials(null) == listOf("nobody") && Total.initials(listOf()) == listOf<String>())
  check("bytes", Total.reversed(byteArrayOf(0, 1, -1)).contentEquals(byteArrayOf(-1, 1, 0)) && Total.reversed(byteArrayOf()).isEmpty())
  check("number or nothing", Total.half(3.0) == 1.5 && Total.half(null) == null)
  check("boolean or nothing", Total.opposite(true) == false && Total.opposite(null) == null)
  check("numbers", Total.doubled(doubleArrayOf(1.0, 2.5)).contentEquals(doubleArrayOf(2.0, 5.0)))
  check("more than the registers", Total.many("a", "bb", "", "dd", 5.0, "ff", true) == "a|bb||dd|5|ff|true")
  check("runs once", Total.log().first() == "ready")
  check("throws", Total.parse("12.5") == 12.5 && said { Total.parse("ção") } == "não é um número: ção" && said { Total.parseNames("") } == "vazio" && Total.parseNames("a,b") == listOf("a", "b"))
  var other = ""
  Thread { other = said { Total.total(doubleArrayOf()) } }.apply { start(); join() }
  check("another thread", other.startsWith("Total: a program belongs to the thread that first called it"))

  // What each call makes ends with it.
  val calls = listOf<Pair<String, () -> Any?>>("numbers" to { Total.total(doubleArrayOf(1.0, 2.0)) }, "text" to { Total.greeting("João", 2.0) }, "texts" to { Total.initials(listOf("ana", "bia")) }, "half" to { Total.half(2.0) }, "throws" to { said { Total.parse("x") } }, "nothing" to { Total.isEven(2.0) })
  for ((name, call) in calls) {
    repeat(20_000) { call() }
    val (java, native) = use()
    val from = System.nanoTime()
    repeat(100_000) { call() }
    val time = (System.nanoTime() - from) / 100_000
    val (javaAfter, nativeAfter) = use()
    println("CALL $name $time ns, left by 100 thousand: ${(javaAfter - java) / 1024} KiB of Java, ${(nativeAfter - native) / 1024} KiB of C")
  }
  println("RUN_ON_ART $failed")
}
