import { jni, type JNIEnv, type jobject } from "native:jni";
import { foreign } from "native:ffi";

const table = foreign.table("jni", { receiver: 0 });
const pin = table.fn<(env: JNIEnv, value: jobject) => jobject>("NewGlobalRef");

@jni.class("dev.example.Handles")
class Handles {
  @jni.method({ args: "explicit" })
  static retain(env: JNIEnv, receiver: jobject, asset: jobject): void {
    receiver;
    pin(env, asset);
  }
}
