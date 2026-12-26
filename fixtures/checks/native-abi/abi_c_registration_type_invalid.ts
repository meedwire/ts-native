import { abi } from "native:ffi";
"use raw";

function invalidPayload(payload: { value: number }): void {
  payload.value;
}

abi.c(invalidPayload);
