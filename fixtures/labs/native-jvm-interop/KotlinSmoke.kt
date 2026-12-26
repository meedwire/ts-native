package interop

// Same JVM binary name as the Java example; compiled/run in a separate classpath.
class NativeMath {
    external fun initialize()
    external fun add(a: Int, b: Int): Int
    external fun greet(name: String): String
    external fun roundTrip(value: Int): Int

    companion object {
        @JvmStatic fun twice(value: Int): Int = value * 2
    }
}

fun main(args: Array<String>) {
    System.load(args[0])
    val nativeMath = NativeMath()
    nativeMath.initialize()
    check(nativeMath.add(-19, 7) == -12)
    check(nativeMath.greet("Kotlin") == "Hello Kotlin")
    check(nativeMath.roundTrip(-21) == -42)
    println("NATIVE_KOTLIN_INTEROP_OK")
}
