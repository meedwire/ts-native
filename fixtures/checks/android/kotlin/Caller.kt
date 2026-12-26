package dev.nativets.checks

interface Watch {
  fun every(flag: Boolean, small: Byte, letter: Char, whole: Int, long: Long, half: Float, wide: Double, text: String, bytes: ByteArray, list: Array<String>, other: Any?): String
  fun big(): Long
  fun letter(): Char
  fun maybe(): String?
  fun own(n: Int): String = "own $n"
}
fun interface Told { fun told(n: Long) }

class Caller {
  private var kept: Told? = null
  fun every(watch: Watch): String =
    "${watch.every(true, -3, 'é', -70000, 5000000000, 0.5f, 1.25, "ação", byteArrayOf(1, 2, 3), arrayOf("a", "b"), null)} ${watch.big()} ${watch.letter()} ${watch.maybe()} ${watch.own(7)}"
  fun tooBig(told: Told) = told.told(Long.MAX_VALUE)
  fun keep(told: Told) { kept = told }
  fun tell(n: Long) { kept?.told(n) }
  fun fromAnother(watch: Watch): String {
    var said = "nothing"
    val other = Thread { said = try { watch.big().toString() } catch (error: Throwable) { error.message ?: "" } }
    other.start()
    other.join()
    return said
  }
}
