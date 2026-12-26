import { foreign, type opaque, type utf8 } from "native:ffi";

type JNIEnv = opaque<"JNIEnv">;
type jclass = opaque<"jclass">;
type jstring = opaque<"jstring">;

const jni = foreign.table("jni", { receiver: 0 });

export const FindClass = jni.fn<(env: JNIEnv, name: utf8) => jclass>("FindClass");
export const NewStringUTF = jni.fn<(env: JNIEnv, bytes: utf8) => jstring>("NewStringUTF");
