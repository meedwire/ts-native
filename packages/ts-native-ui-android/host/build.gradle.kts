plugins {
    id("com.android.application") version "8.5.0" apply false
    id("org.jetbrains.kotlin.android") version "2.0.0" apply false
}
providers.gradleProperty("ntuiOut").orNull?.takeIf { it.isNotBlank() }?.let { layout.buildDirectory.set(rootDir.resolve(it).resolve("root")) }
