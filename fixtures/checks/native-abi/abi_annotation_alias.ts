import { abi as nativeEntry, type i32 } from "native:ffi";
"use raw";

export function annotationScalar(value: i32): i32 { return value + 1; }
nativeEntry.c(annotationScalar);

@nativeEntry("value", "raw-return", "raw-param")
export function annotationValue(value: number): number { return value; }
