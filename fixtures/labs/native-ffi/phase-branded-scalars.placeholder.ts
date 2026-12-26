import type { jboolean, jdouble, jint, jlong } from "native:jni";

export const phaseBrandedScalars = {
  phase: "branded-scalars",
  intendedImports: ["jboolean", "jdouble", "jint", "jlong"],
  examples: ["jint", "jlong", "jdouble"],
  note: "phase gate for branded scalar aliases without asserting support yet",
  status: "placeholder",
} as const;

void (0 as unknown as jboolean | jdouble | jint | jlong);
