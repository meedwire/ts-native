import type { JNIEnv, jint, jstring } from "native:jni";

export const phaseNativeJni = {
  phase: "native:jni-importable",
  intendedImports: ["JNIEnv", "jint", "jstring"],
  exampleSignature: "(env: JNIEnv) => jint",
  handleExample: "jstring",
  status: "placeholder",
} as const;

void (0 as unknown as JNIEnv | jint | jstring);
