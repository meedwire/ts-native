import { jni } from "native:jni";

@jni.class("dev.ts_native.Outer$Nested")
class MangledEntry {
  @jni.method()
  echo_value(value: string): string { return value; }
}
