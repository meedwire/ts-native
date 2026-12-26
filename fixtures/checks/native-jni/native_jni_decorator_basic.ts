/**
 * Compile-only fixture: @jni.class + @jni.method decorator synthesis.
 * Validates that the compiler synthesizes Java_* JNI export functions from
 * decorated class methods without emitting runtime __decorate.
 */
import { jni, type Env, type ObjectRef } from "native:jni";

// Implicit args mode (default): JNIEnv* and jobject are hidden from the body.
@jni.class("com.example.Greeter")
class Greeter {
  @jni.method()
  greet(name: string): string {
    return "Hello " + name;
  }

  @jni.method()
  add(a: number, b: number): number {
    return a + b;
  }

  @jni.method({ args: "implicit" })
  ping(): void {}
}

// Explicit args mode: body receives JNIEnv* and jobject as first two params.
@jni.class("com.example.Math")
class Math {
  @jni.method({ args: "explicit" })
  multiply(env: Env, obj: ObjectRef, x: number, y: number): number {
    return x * y;
  }
}
