// The window of an app on Android. It passes on what the person and the system do, and asks for a frame when one is due: everything else
// is in the library (`ts-native-ui-app/src/program.ts` says what each call takes). All of it runs on the main thread, in the order the
// system gives it, so a touch is on the screen in the frame it came in.
package dev.nativets.ui

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.res.AssetManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorSpace
import android.graphics.PixelFormat
import android.hardware.HardwareBuffer
import android.media.Image
import android.media.ImageReader
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.Choreographer
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.Surface
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputMethodManager
import android.widget.FrameLayout
import android.window.OnBackInvokedDispatcher
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import kotlin.math.hypot

private const val DOWN = 0
private const val MOVE = 1
private const val UP = 2
private const val CANCEL = 3
private const val INSERT = 0
private const val COMPOSE = 1
private const val COMMIT = 2
private const val BACKSPACE = 1
private const val DELETE = 2
private const val ENTER = 7
private const val SHIFT = 1
// How long without a frame is a pause between two moves, and how long after that the page is at rest.
private const val PAUSE_AFTER_MS = 40L
private const val REST_AFTER_MS = 600L

class MainActivity : Activity(), SurfaceHolder.Callback2, Choreographer.FrameCallback {
    private external fun nativeInit(assets: AssetManager)
    private external fun nativeSurface(surface: Surface): Int
    private external fun nativeNatives(container: View): Int
    private external fun nativeNativeAt(x: Int, y: Int): Int
    private external fun nativeSurfaceLost()
    private external fun nativeResize(width: Int, height: Int, scaleMilli: Int, left: Int, top: Int, right: Int, bottom: Int)
    private external fun nativeRenderFrame(ms: Int, us: Int): Int
    private external fun nativeFrameGc()
    private external fun nativeIdleGc(rested: Int): Int
    private external fun nativePointer(what: Int, id: Int, x: Int, y: Int, ms: Int, mouse: Int)
    private external fun nativeWheel(x: Int, y: Int, dx: Int, dy: Int)
    private external fun nativeKey(code: Int, modifiers: Int): Int
    private external fun nativeTextByte(byte: Int)
    private external fun nativeText(what: Int)
    private external fun nativeCommand(what: Int)
    private external fun nativeTyping(): Int
    private external fun nativeLight(): Int
    private external fun nativeCover(height: Int)
    private external fun nativeBack(): Int
    // Only a program that waits for the answer of another Activity has this one: `startForResult` of `android:app` gives it to Java.
    private external fun nativeActivityResult(request: Int, result: Int, data: Intent?)

    private val main = Handler(Looper.getMainLooper())
    private val clock = Choreographer.getInstance()
    private lateinit var view: Page
    private lateinit var natives: Natives
    // The page as a picture of the window, where it has components of the system.
    private var sheet: Sheet? = null
    private var shows = false
    private var asked = false
    private var early = false
    // What the page asked for last, and whether a finger just touched it without dragging.
    private var keyboard = false
    private var tapped = false
    private var downX = 0f
    private var downY = 0f
    // A field of the page has the focus.
    val typing: Boolean get() = shows && nativeTyping() != 0
    private var density = 1f
    private var width = 0
    private var height = 0
    private var bars = Insets.NONE
    private var light = 3
    private var trace: FrameTrace? = null
    private val later = Runnable { ask() }
    private var rested = false
    private val idle = object : Runnable {
        override fun run() {
            if (nativeIdleGc(if (rested) 1 else 0) != 0) main.post(this)
            else if (!rested) { rested = true; main.postDelayed(this, REST_AFTER_MS) }
        }
    }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        // The fastest the display goes. What is still asks for no frame, so it costs nothing.
        @Suppress("DEPRECATION")
        val fastest = windowManager.defaultDisplay.supportedModes.maxByOrNull { it.refreshRate }
        if (fastest != null) window.attributes = window.attributes.also { it.preferredDisplayModeId = fastest.modeId }
        if (intent.getBooleanExtra("trace", false)) trace = FrameTrace { 1e9 / view.display.refreshRate }
        density = resources.displayMetrics.density
        val began = System.nanoTime()
        for (byte in codeCacheDir.path.toByteArray()) nativeTextByte(byte.toInt() and 255)
        nativeInit(assets)
        trace?.note("init", System.nanoTime() - began)
        view = Page(this)
        natives = Natives(this)
        if (nativeNatives(natives) != 0) {
            // The components of the system are in the window, and the page is over it, open where one is.
            window.setFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED, WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED)
            if (Build.VERSION.SDK_INT >= 29) sheet = Sheet(this)
            val page: View = sheet ?: SurfaceView(this).apply {
                setZOrderOnTop(true)
                holder.setFormat(PixelFormat.TRANSLUCENT)
                holder.addCallback(this@MainActivity)
            }
            setContentView(FrameLayout(this).apply { for (part in listOf(natives, page, view)) addView(part) })
        } else {
            // The page is drawn to the window itself: nothing of the system draws in it, so it keeps no other surface for this one.
            window.takeSurface(this)
            setContentView(view)
        }
        view.requestFocus()
        // The page is inside the bars of the system, and its color goes on behind them: the system must not put another there.
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.TRANSPARENT
        @Suppress("DEPRECATION")
        window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
        writeBars(3)
        ViewCompat.setOnApplyWindowInsetsListener(view) { _, insets ->
            bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            size()
            val covered = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom - bars.bottom
            nativeCover(milli(covered.coerceAtLeast(0).toFloat()))
            ask()
            WindowInsetsCompat.CONSUMED
        }
        if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { goBack() }
        waitTimers(this)
    }

    // The app is open and something else calls it: a link, a notification.
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent) }

    override fun onDestroy() {
        if (owner === this) owner = null
        clock.removeFrameCallback(this)
        main.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        try { nativeActivityResult(request, result, data) } catch (_: UnsatisfiedLinkError) { return }
        ask()
    }

    override fun surfaceCreated(holder: SurfaceHolder) { shows = nativeSurface(holder.surface) != 0 }
    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
        density = resources.displayMetrics.density
        this.width = width
        this.height = height
        size()
    }
    // The page is there when the window is.
    override fun surfaceRedrawNeeded(holder: SurfaceHolder) { if (shows) draw(System.nanoTime()) }
    override fun surfaceDestroyed(holder: SurfaceHolder) {
        shows = false
        nativeSurfaceLost()
    }

    // The surface of the sheet, which has another one for each size.
    fun sheetSurface(surface: Surface?, width: Int, height: Int) {
        if (shows) { shows = false; nativeSurfaceLost() }
        if (surface == null) return
        shows = nativeSurface(surface) != 0
        density = resources.displayMetrics.density
        this.width = width
        this.height = height
        size()
        if (shows) draw(System.nanoTime())
    }
    private fun size() {
        if (width > 0) nativeResize(width, height, (density * 1000).toInt(), bars.left, bars.top, bars.right, bars.bottom)
    }
    private fun goBack() { if (nativeBack() == 0) moveTaskToBack(true) else ask() }
    // Where the system has no `onBackInvokedDispatcher`.
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() { goBack() }

    fun ask() {
        early = false
        // Behind another app there is no frame: the timers run without one, or the thread that waits for them would ask again and again.
        if (!shows) {
            nativeTick()
            nativeFrameGc()
            main.removeCallbacks(idle)
            rested = false
            main.postDelayed(idle, PAUSE_AFTER_MS)
            return
        }
        if (asked) return
        asked = true
        clock.postFrameCallback(this)
    }
    override fun doFrame(time: Long) {
        asked = false
        if (!shows) return
        // Asked for before the drawing: asked after it, a frame that takes nearly all of its time misses the next beat, and so each second one.
        ask()
        early = true
        draw(time)
    }
    private fun draw(time: Long) {
        val since = time - start * 1_000_000L
        main.removeCallbacks(later)
        main.removeCallbacks(idle)
        val began = System.nanoTime()
        val wait = nativeRenderFrame((since / 1_000_000L).toInt(), (since / 1000L % 1000L).toInt())
        sheet?.show()
        val drawn = System.nanoTime()
        nativeFrameGc()
        trace?.frame(time, began, drawn - began, System.nanoTime() - drawn, wait == 0)
        if (wait == 0) ask() else {
            // Nobody else wants it.
            if (early) {
                clock.removeFrameCallback(this)
                asked = false
                early = false
            }
            if (wait > 0) main.postDelayed(later, wait.toLong())
            rested = false
            main.postDelayed(idle, PAUSE_AFTER_MS)
        }
        if (nativeLight() != light) writeBars(nativeLight())
        showKeyboard(typing)
    }
    // What the system writes in its bars is dark over a light page, and light over a dark one.
    private fun writeBars(over: Int) {
        light = over
        WindowCompat.getInsetsController(window, view).run {
            isAppearanceLightStatusBars = over and 1 != 0
            isAppearanceLightNavigationBars = over and 2 != 0
        }
    }
    private fun showKeyboard(on: Boolean) {
        // Who closed the keyboard with the field still in use gets it back by touching the field, not at the next blink of the caret.
        val again = tapped && on
        tapped = false
        if (on == keyboard && !again) return
        val before = keyboard
        keyboard = on
        val method = getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
        if (on) {
            if (!before) method.restartInput(view)
            method.showSoftInput(view, 0)
        } else method.hideSoftInputFromWindow(view.windowToken, 0)
    }

    private fun milli(px: Float): Int = (px * 1000f / density).toInt()
    // A touch where a component of the system is seen is its own.
    fun native(event: MotionEvent): Boolean = nativeNativeAt(milli(event.x - bars.left), milli(event.y - bars.top)) != 0
    fun touch(event: MotionEvent) {
        trace?.touch(event)
        val at = event.actionIndex
        if (event.actionMasked == MotionEvent.ACTION_DOWN) { downX = event.x; downY = event.y }
        if (event.actionMasked == MotionEvent.ACTION_UP) tapped = hypot(event.x - downX, event.y - downY) < ViewConfiguration.get(this).scaledTouchSlop
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN -> send(DOWN, event, at)
            MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP -> send(UP, event, at)
            MotionEvent.ACTION_CANCEL -> send(CANCEL, event, at)
            MotionEvent.ACTION_MOVE -> for (i in 0 until event.pointerCount) {
                val id = event.getPointerId(i)
                for (h in 0 until event.historySize) {
                    nativePointer(MOVE, id, milli(event.getHistoricalX(i, h) - bars.left), milli(event.getHistoricalY(i, h) - bars.top), (event.getHistoricalEventTime(h) - start).toInt(), 0)
                }
                send(MOVE, event, i)
            }
        }
        ask()
    }
    private fun send(what: Int, event: MotionEvent, i: Int) {
        val mouse = if (event.getToolType(i) == MotionEvent.TOOL_TYPE_MOUSE) 1 else 0
        nativePointer(what, event.getPointerId(i), milli(event.getX(i) - bars.left), milli(event.getY(i) - bars.top), (event.eventTime - start).toInt(), mouse)
    }
    override fun onGenericMotionEvent(event: MotionEvent): Boolean {
        if (event.actionMasked != MotionEvent.ACTION_SCROLL || !event.isFromSource(InputDevice.SOURCE_CLASS_POINTER)) return super.onGenericMotionEvent(event)
        nativeWheel(milli(event.x - bars.left), milli(event.y - bars.top), (event.getAxisValue(MotionEvent.AXIS_HSCROLL) * 48000).toInt(), (event.getAxisValue(MotionEvent.AXIS_VSCROLL) * -48000).toInt())
        ask()
        return true
    }

    fun text(text: String, what: Int) {
        for (byte in text.toByteArray()) nativeTextByte(byte.toInt() and 255)
        nativeText(what)
        ask()
    }
    fun press(code: Int, modifiers: Int = 0): Boolean = (nativeKey(code, modifiers) != 0).also { ask() }
    fun key(event: KeyEvent): Boolean {
        if (event.isCtrlPressed && event.keyCode != KeyEvent.KEYCODE_CTRL_LEFT) {
            val command = when (event.keyCode) { KeyEvent.KEYCODE_A -> 1; KeyEvent.KEYCODE_Z -> if (event.isShiftPressed) 3 else 2; else -> return false }
            nativeCommand(command)
            ask()
            return true
        }
        val code = when (event.keyCode) {
            KeyEvent.KEYCODE_DEL -> BACKSPACE
            KeyEvent.KEYCODE_FORWARD_DEL -> DELETE
            KeyEvent.KEYCODE_DPAD_LEFT -> 3
            KeyEvent.KEYCODE_DPAD_RIGHT -> 4
            KeyEvent.KEYCODE_MOVE_HOME -> 5
            KeyEvent.KEYCODE_MOVE_END -> 6
            KeyEvent.KEYCODE_DPAD_UP -> 11
            KeyEvent.KEYCODE_DPAD_DOWN -> 12
            KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> ENTER
            KeyEvent.KEYCODE_TAB -> 8
            KeyEvent.KEYCODE_ESCAPE -> 9
            else -> 0
        }
        if (code != 0) return press(code, if (event.isShiftPressed) SHIFT else 0)
        val letter = event.unicodeChar
        if (letter < 32 || !typing) return false
        text(String(Character.toChars(letter)), INSERT)
        return true
    }

    companion object {
        val start = SystemClock.uptimeMillis()
        private var owner: MainActivity? = null
        private var waiting = false
        private val taken = java.util.concurrent.Semaphore(0)
        @JvmStatic private external fun nativeTimersWaitReady(): Int
        @JvmStatic private external fun nativeTick()
        init { System.loadLibrary("app") }

        // A thread of the process that sleeps until a timer of the app is due and then asks for a frame, where the timer runs.
        private fun waitTimers(activity: MainActivity) {
            owner = activity
            if (waiting) return
            waiting = true
            val main = Handler(Looper.getMainLooper())
            Thread({
                while (nativeTimersWaitReady() > 0) {
                    main.post {
                        val page = owner
                        if (page != null) page.ask() else nativeTick()
                        main.postDelayed({ taken.release() }, 4)
                    }
                    taken.acquire()
                }
            }, "NtuiTimers").apply { isDaemon = true }.start()
        }
    }
}

// The page of an app with components of the system. A surface of its own reaches the screen in a frame of its own, apart from the window
// where the components move: this one is drawn by the window, in the frame that moves them.
@androidx.annotation.RequiresApi(29)
private class Sheet(private val host: MainActivity) : View(host) {
    private var reader: ImageReader? = null
    // What the window draws now, and what it may still be drawing.
    private var now: Image? = null
    private var before: Image? = null
    private var picture: Bitmap? = null
    private val colors = ColorSpace.get(ColorSpace.Named.SRGB)
    override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
        close()
        if (width == 0 || height == 0) return
        reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 4, HardwareBuffer.USAGE_GPU_SAMPLED_IMAGE or HardwareBuffer.USAGE_GPU_COLOR_OUTPUT)
        host.sheetSurface(reader!!.surface, width, height)
    }
    override fun onDetachedFromWindow() { close(); super.onDetachedFromWindow() }
    private fun close() {
        val old = reader ?: return
        host.sheetSurface(null, 0, 0)
        picture = null
        before?.close()
        now?.close()
        before = null
        now = null
        old.close()
        reader = null
    }
    // The library drew a picture, and waited for the GPU to be done with it.
    fun show() {
        val next = reader?.acquireLatestImage() ?: return
        before?.close()
        before = now
        now = next
        next.hardwareBuffer?.use { picture = Bitmap.wrapHardwareBuffer(it, colors) }
        invalidate()
    }
    override fun onDraw(canvas: Canvas) { picture?.let { canvas.drawBitmap(it, 0f, 0f, null) } }
}

// Where the components of the system go. The library calls it.
class Natives(private val host: MainActivity) : FrameLayout(host) {
    private val slop = ViewConfiguration.get(host).scaledTouchSlop
    private var down: MotionEvent? = null
    fun add(view: View) { addView(view, LayoutParams(0, 0)) }
    // Only a new size is a layout: a page that scrolls moves what is drawn already.
    fun place(view: View, left: Int, top: Int, width: Int, height: Int) {
        val now = view.layoutParams
        if (now.width != width || now.height != height) view.layoutParams = LayoutParams(width, height)
        view.translationX = left.toFloat()
        view.translationY = top.toFloat()
        view.visibility = VISIBLE
    }
    fun hide(view: View) { view.visibility = INVISIBLE }
    fun remove(view: View) { removeView(view) }
    fun ask() { host.ask() }
    // A finger that drags is for the page to scroll, unless the component said it wants it (`requestDisallowInterceptTouchEvent`).
    override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
        val from = down
        if (event.actionMasked == MotionEvent.ACTION_DOWN) { from?.recycle(); down = MotionEvent.obtain(event) }
        else if (event.actionMasked == MotionEvent.ACTION_MOVE && from != null && hypot(event.x - from.x, event.y - from.y) > slop) {
            host.touch(from)
            return true
        }
        return false
    }
    @Suppress("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (event.actionMasked == MotionEvent.ACTION_DOWN) return true
        host.touch(event)
        return true
    }
}
// What the touches come to, and where the keyboard writes. The text lives in the library: this keeps none of it.
private class Page(private val host: MainActivity) : View(host) {
    init {
        isFocusable = true
        isFocusableInTouchMode = true
    }
    @Suppress("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (event.actionMasked == MotionEvent.ACTION_DOWN && host.native(event)) return false
        host.touch(event)
        return true
    }
    override fun onKeyDown(code: Int, event: KeyEvent): Boolean = host.key(event) || super.onKeyDown(code, event)
    override fun onCheckIsTextEditor() = host.typing
    override fun onCreateInputConnection(info: EditorInfo): InputConnection? {
        if (!host.typing) return null
        info.inputType = EditorInfo.TYPE_CLASS_TEXT
        info.imeOptions = EditorInfo.IME_ACTION_DONE or EditorInfo.IME_FLAG_NO_FULLSCREEN
        return object : BaseInputConnection(this, false) {
            override fun commitText(text: CharSequence, position: Int): Boolean { host.text(text.toString(), INSERT); return true }
            override fun setComposingText(text: CharSequence, position: Int): Boolean { host.text(text.toString(), COMPOSE); return true }
            override fun finishComposingText(): Boolean { host.text("", COMMIT); return true }
            override fun deleteSurroundingText(before: Int, after: Int): Boolean {
                repeat(before) { host.press(BACKSPACE) }
                repeat(after) { host.press(DELETE) }
                return true
            }
            override fun sendKeyEvent(event: KeyEvent): Boolean = event.action != KeyEvent.ACTION_DOWN || host.key(event)
            override fun performEditorAction(action: Int): Boolean = host.press(ENTER)
        }
    }
}

// `am start --ez trace true`: what the frames cost, a line for each run of them and one for each frame that came late.
private class FrameTrace(private val period: () -> Double) {
    private val costs = LongArray(4096)
    private var count = 0
    private var last = 0L
    private var late = 0
    private var before = ""
    fun touch(event: MotionEvent) { if (event.actionMasked != MotionEvent.ACTION_MOVE) Log.i("NTUI", "touch ${event.actionMasked} before frame $count") }
    fun note(what: String, ns: Long) { Log.i("NTUI", "$what ${ns / 1000} us") }
    // TIME is that of the display, BEGAN when the frame got to run, all in ns.
    fun frame(time: Long, began: Long, cost: Long, collected: Long, more: Boolean) {
        val gap = if (count > 0) (time - last) / period() else 0.0
        val about = "${(began - time) / 1000} after the display, frame ${cost / 1000}, collector ${collected / 1000}"
        if (gap > 1.5) {
            late++
            Log.i("NTUI", "late: frame $count, %.1f periods; before it: %s; it: %s".format(gap, before, about))
        }
        before = about
        last = time
        costs[count++] = cost
        if (more && count < costs.size) return
        Log.i("NTUI", "the first of them, us: " + costs.take(minOf(count, 16)).joinToString(" ") { (it / 1000).toString() })
        val sorted = costs.copyOf(count).also { it.sort() }
        Log.i("NTUI", "frames $count late $late us p50 ${sorted[count / 2] / 1000} p95 ${sorted[count * 95 / 100] / 1000} max ${sorted[count - 1] / 1000}")
        count = 0
        late = 0
    }
}
