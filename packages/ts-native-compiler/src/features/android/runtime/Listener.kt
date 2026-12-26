// An interface of Java whose methods are functions of the program. `generate.ts` says which ones it gave, and `listener.ts` runs them.
package dev.nativets

import android.os.Handler
import android.os.Looper
import java.lang.invoke.MethodHandles
import java.lang.reflect.InvocationHandler
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method
import java.lang.reflect.Proxy
import java.util.concurrent.ConcurrentLinkedQueue

class Listener private constructor(private val id: Long, private val kind: Class<*>, private val given: List<String>) : InvocationHandler {
  // The program has one thread: the one that made this, or the one of the screen when that one has no loop to be called in.
  private val loop: Looper? = Looper.myLooper() ?: Looper.getMainLooper()
  private val home: Thread = loop?.thread ?: Thread.currentThread()

  override fun invoke(proxy: Any, method: Method, args: Array<Any?>?): Any? {
    val values = args ?: emptyArray()
    if (method.declaringClass == Any::class.java) return when (method.name) {
      "equals" -> proxy === values[0]
      "hashCode" -> System.identityHashCode(proxy)
      else -> kind.name
    }
    val which = given.indexOf("${method.name}/${values.size}")
    val answer = method.returnType
    if (which < 0) return ownOf(proxy, method, values)
    if (Thread.currentThread() !== home) {
      check(answer == Void.TYPE && loop != null) { "android: ${kind.name}.${method.name} was called in another thread, which cannot wait for the program" }
      Handler(loop).post { call(id, which, plain(values)) }
      return null
    }
    val said = call(id, which, plain(values))
    if (said !is Double) return said
    return when (answer) {
      java.lang.Boolean.TYPE -> said != 0.0
      java.lang.Byte.TYPE -> said.toInt().toByte()
      java.lang.Short.TYPE -> said.toInt().toShort()
      Character.TYPE -> said.toInt().toChar()
      Integer.TYPE -> said.toInt()
      java.lang.Long.TYPE -> said.toLong()
      java.lang.Float.TYPE -> said.toFloat()
      else -> said
    }
  }

  protected fun finalize() { gone.add(id) }

  companion object {
    private val gone = ConcurrentLinkedQueue<Long>()

    /** `given` has the name and the count of parameters of each method, by the number that the program knows it by. */
    @JvmStatic fun make(id: Long, kind: Class<*>, given: String): Any = Proxy.newProxyInstance(kind.classLoader ?: Listener::class.java.classLoader, arrayOf(kind), Listener(id, kind, given.split(' ')))
    /** One that Java holds no more, or 0. */
    @JvmStatic fun gone(): Long = gone.poll() ?: 0L
    @JvmStatic private external fun call(id: Long, which: Int, values: Array<Any?>): Any?

    /** Every number, `Boolean` and `Char` is a `Number` for the program. */
    private fun plain(values: Array<Any?>): Array<Any?> = Array(values.size) { at -> when (val one = values[at]) { is Boolean -> if (one) 1 else 0; is Char -> one.code; else -> one } }

    /** `InvocationHandler.invokeDefault`, which Android has since 35. */
    private val invokeDefault: Method? = InvocationHandler::class.java.methods.find { it.name == "invokeDefault" }

    /** The body that the interface itself has for a method that the program did not give. */
    private fun ownOf(proxy: Any, method: Method, values: Array<Any?>): Any? {
      if (invokeDefault != null) return try { invokeDefault.invoke(null, proxy, method, values) } catch (error: InvocationTargetException) { throw error.targetException }
      // Before it, the public ways refuse the interfaces of the system itself.
      val type = method.declaringClass
      val look = MethodHandles.Lookup::class.java.getDeclaredConstructor(Class::class.java, Integer.TYPE).also { it.isAccessible = true }.newInstance(type, -1)
      return look.unreflectSpecial(method, type).bindTo(proxy).invokeWithArguments(*values)
    }
  }
}
