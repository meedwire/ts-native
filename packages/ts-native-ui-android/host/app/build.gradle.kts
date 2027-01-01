// The Android project of an app. What is of the app comes from outside: `ts-native` passes it with -P, and a copy made by `ts-native eject`
// has it in its gradle.properties.
//   ntuiEntry   the .tsx of the app                    ntuiCompiler  the compiler (`ts-native-compiler/src/cli.ts`)
//   ntuiAppId   the application id                     ntuiOut       where to build (left out: `build`, beside each part)
//   ntuiAppName the name under the icon                ntuiAbi       arm64-v8a (left out) or armeabi-v7a
//   ntuiVersion, ntuiVersionCode  what people see and what the system compares (left out: 1.0 and 1)
//   ntuiRes     a folder of `res` with mipmap/ic_launcher, the icon (left out: the one of the system)
//   ntuiOpt     O0, O1 or O2 (left out)
//   ntuiPermissions  the permissions the app asks for, with commas between them; the ones of the network go by themselves
//   ntuiScheme  the addresses of the app are `<scheme>://...` (left out: it has none)
//   ntuiLauncher  the assembly of the launcher, in an app with updates (left out: the Activity opens the app itself)
// NTUI_ANDROID_SIGNING, in the environment and never in a project: a file with storeFile, storePassword, keyAlias and keyPassword, the key of who publishes.
//   ntuiProgram the assembly of the app, when it was compiled before: only `ts-native dev` does it, and that app may use the network
import groovy.json.JsonSlurper
import org.jetbrains.kotlin.gradle.plugin.getKotlinPluginVersion
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

fun given(name: String): String? = providers.gradleProperty(name).orNull?.takeIf { it.isNotBlank() }
fun needed(name: String): String = given(name) ?: throw GradleException("Pass -P$name (see app/build.gradle.kts)")

val compiler = rootDir.resolve(needed("ntuiCompiler")).canonicalFile
val entry = rootDir.resolve(needed("ntuiEntry")).canonicalFile
val abi = given("ntuiAbi") ?: "arm64-v8a"
given("ntuiOut")?.let { layout.buildDirectory.set(rootDir.resolve(it).resolve("app")) }
val generated = layout.buildDirectory.dir("generated/ts-native").get().asFile
val library = generated.resolve("app.so")
// The compiler leaves the assembly of an Android library beside its name, and CMake links it.
val compiled = given("ntuiProgram")?.let { rootDir.resolve(it).canonicalFile }
val program = compiled ?: generated.resolve("app.so.s")
// And the classes of the `.kt` files that the program imports.
val classes = program.resolveSibling("app.so.classes.jar")
// And what the program needs of who puts it in an app.
val needs = program.resolveSibling("app.so.link.json")
val pictures = generated.resolve("assets")
val launcher = given("ntuiLauncher")?.let { rootDir.resolve(it).canonicalFile }
val note = generated.resolve("note")
// The compiler of Kotlin of this build compiles them.
val kotlinJars by configurations.creating

val compileApp by tasks.registering(Exec::class) {
    val javaRoot = file("src/main/java")
    val made = compiled != null
    onlyIf { !made }
    workingDir = entry.parentFile
    // The names of what the library gives the Activity come from its class.
    environment("NTUI_ANDROID_JAVA_ROOT", javaRoot.absolutePath)
    val jars: FileCollection = kotlinJars
    doFirst { generated.mkdirs(); environment("NATIVE_KOTLIN_COMPILER", jars.asPath) }
    inputs.files(jars)
    commandLine(
        "bun", compiler.path, "compile", entry.absolutePath, "-o", library.absolutePath, "--artifact=shared", "--platform=android",
        "--arch=" + (if (abi == "armeabi-v7a") "armv7" else "arm64"), "--opt-level=" + (given("ntuiOpt") ?: "O2"),
    )
    // The program is made of the app and of the packages of the engine.
    inputs.files(fileTree(entry.parentFile) {
        include("**/*.ts", "**/*.tsx", "**/*.css", "**/*.svg", "**/*.ttf", "**/*.kt")
        exclude("android/**", "macos/**", "dist/**", "**/node_modules/**", "**/build/**")
    })
    inputs.files(fileTree(compiler.parentFile.parentFile.parentFile) {
        for (family in listOf("ts-native-*", "native-*")) include("$family/src/**/*.ts", "$family/src/**/*.tsx", "$family/src/**/*.css", "$family/src/**/*.kt")
        exclude("**/node_modules/**", "**/*.test.ts")
    })
    inputs.files(fileTree(javaRoot))
    inputs.property("abi", abi)
    inputs.property("opt", given("ntuiOpt") ?: "O2")
    outputs.files(program, classes, needs)
}

// `src` of a picture is from the folder of the app, and only `assets` goes with it.
val copyPictures by tasks.registering(Sync::class) {
    from(entry.parentFile.resolve("assets")) { into("assets") }
    from(entry.parentFile.resolve("app/assets")) { into("assets") }
    into(pictures)
}

// The permissions of the app: the ones its project asks for, and the ones the compiler saw that the program needs, with its services. And the filter of its addresses.
abstract class WritePermissions : DefaultTask() {
    @get:Input abstract val asked: ListProperty<String>
    @get:InputFile abstract val needs: RegularFileProperty
    @get:Input @get:Optional abstract val scheme: Property<String>
    @get:OutputFile abstract val manifest: RegularFileProperty
    // What an update cannot change, for the app and who publishes to compare: a version that needs another one waits for the installer.
    @get:OutputFile @get:Optional abstract val note: RegularFileProperty

    @TaskAction fun write() {
        val program = JsonSlurper().parse(needs.get().asFile) as Map<*, *>
        val needed = program["androidPermissions"] as List<*>? ?: emptyList<String>()
        val lines = (asked.get() + needed).map { it.toString() }.toSortedSet().joinToString("") { "    <uses-permission android:name=\"$it\" />\n" }
        // One task for the app: an address that comes to it open brings it to the front, with no second page of the program.
        val links = scheme.orNull?.let {
            """    <application><activity android:name="dev.nativets.ui.MainActivity" android:launchMode="singleTask"><intent-filter>
        <action android:name="android.intent.action.VIEW" /><category android:name="android.intent.category.DEFAULT" /><category android:name="android.intent.category.BROWSABLE" /><data android:scheme="$it" />
    </intent-filter></activity></application>
"""
        } ?: ""
        val services = (program["androidServices"] as Map<*, *>?)?.entries?.joinToString("", "    <application>\n", "    </application>\n") { (name, values) ->
            "        <service android:name=\"$name\"${(values as Map<*, *>).entries.joinToString("") { (key, value) -> " $key=\"$value\"" }} />\n"
        } ?: ""
        manifest.get().asFile.writeText("<manifest xmlns:android=\"http://schemas.android.com/apk/res/android\">\n$lines$links$services</manifest>\n")
        note.orNull?.asFile?.writeText(lines + links + services)
    }
}
val writePermissions by tasks.registering(WritePermissions::class) {
    dependsOn(compileApp)
    asked = given("ntuiPermissions")?.split(",") ?: emptyList()
    needs = this@Build_gradle.needs
    scheme = given("ntuiScheme")
    if (launcher != null) note = this@Build_gradle.note.resolve("ts-native-host.txt")
}
androidComponents { onVariants { it.sources.manifests.addGeneratedManifestFile(writePermissions, WritePermissions::manifest) } }

android {
    namespace = "dev.nativets.ui"
    compileSdk = 35
    ndkVersion = "28.2.13676358"
    sourceSets.getByName("main").assets.srcDir(pictures)
    if (launcher != null) sourceSets.getByName("main").assets.srcDir(note)
    if (compiled != null) sourceSets.getByName("debug").manifest.srcFile("src/live/AndroidManifest.xml")
    given("ntuiRes")?.let { sourceSets.getByName("main").res.srcDir(rootDir.resolve(it)) }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    defaultConfig {
        applicationId = needed("ntuiAppId")
        minSdk = 24
        targetSdk = 35
        versionCode = (given("ntuiVersionCode") ?: "1").toInt()
        versionName = given("ntuiVersion") ?: "1.0"
        manifestPlaceholders["appName"] = given("ntuiAppName") ?: needed("ntuiAppId")
        manifestPlaceholders["appIcon"] = if (given("ntuiRes") == null) "@android:drawable/sym_def_app_icon" else "@mipmap/ic_launcher"
        ndk { abiFilters += abi }
        externalNativeBuild { cmake { arguments += listOf("-DAPP=$program", "-DLIVE=${compiled != null}", "-DLAUNCHER=${launcher ?: ""}") } }
    }
    externalNativeBuild {
        cmake {
            path = file("CMakeLists.txt")
            given("ntuiOut")?.let { buildStagingDirectory = rootDir.resolve(it).resolve("cxx") }
        }
    }
    val signing = System.getenv("NTUI_ANDROID_SIGNING")?.takeIf { it.isNotBlank() }?.let { File(it) }
    if (signing != null) signingConfigs.create("publisher") {
        val key = Properties().apply { signing.inputStream().use { load(it) } }
        fun part(name: String): String = key.getProperty(name)?.takeIf { it.isNotBlank() } ?: throw GradleException("${signing.name} has no $name")
        storeFile = signing.absoluteFile.parentFile.resolve(part("storeFile"))
        storePassword = part("storePassword")
        keyAlias = part("keyAlias")
        keyPassword = part("keyPassword")
    }
    buildTypes {
        // Without the key of who publishes, the one of debug: to be installed and measured. A later version only installs over this one with the same key.
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("publisher") ?: signingConfigs.getByName("debug")
        }
    }
}

tasks.matching { it.name == "preBuild" || it.name.contains("CMake") || it.name.contains("externalNativeBuild") }
    .configureEach { dependsOn(compileApp, copyPictures, writePermissions) }

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation(files(classes).builtBy(compileApp))
    kotlinJars("org.jetbrains.kotlin:kotlin-compiler-embeddable:${getKotlinPluginVersion()}")
}
