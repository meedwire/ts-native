package dev.nativets.ui

import android.app.Application
import android.content.Context

/**
 * The process of the app. Loading the library runs the modules of the program, and that starts here, in a thread of its own, while the main
 * one still makes the activity: `MainActivity` asks for the library again and waits for what is left. Nothing else of the program runs
 * before the modules end, so there is one thread of it at a time.
 */
class App : Application() {
    override fun attachBaseContext(base: Context) {
        super.attachBaseContext(base)
        // As deep as the main thread of a process goes: a module may recur as far as it did there.
        Thread(null, { System.loadLibrary("app") }, "app", 8L shl 20).start()
    }
}
