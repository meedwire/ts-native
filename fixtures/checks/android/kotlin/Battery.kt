package dev.nativets.checks

import android.net.Uri

class Battery(val name: String) {
  var kind = 1
  fun level(): Double = 0.5
  fun parts(of: Array<String>, uri: Uri?): Array<String> = if (uri == null) of else of + uri.toString()
  fun owner(): String? = null
  fun older(): Battery = Battery("$name, older")
  fun fail(): Nothing = throw IllegalStateException("it is gone")
  fun spares(): Spares = Spares(3)
  companion object { @JvmStatic fun sum(a: Int, b: Long): Long = a + b }
}

fun twice(of: String): String = of + of
