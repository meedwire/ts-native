import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  WIN64_FFI_LAYOUT_ABI,
  array,
  planFfiLayout,
  scalar,
  struct,
} from "@meedwire/ts-native-compiler/ffi-layout";
import {
  DXGI_ADAPTER_DESC1_DEDICATED_VIDEO_MEMORY,
  DXGI_ADAPTER_DESC1_DESCRIPTION,
  DXGI_ADAPTER_DESC1_DESCRIPTION_CHARS,
  DXGI_ADAPTER_DESC1_DEVICE_ID,
  DXGI_ADAPTER_DESC1_FLAGS,
  DXGI_ADAPTER_DESC1_SIZE,
  DXGI_ADAPTER_DESC1_VENDOR_ID,
} from "./dxgi-layout.ts";

// DXGI_ADAPTER_DESC1 como o dxgi.h declara (LUID = { DWORD, LONG }).
const planned = planFfiLayout(
  struct([
    { name: "Description", type: array(scalar("u16"), 128) },
    { name: "VendorId", type: scalar("u32") },
    { name: "DeviceId", type: scalar("u32") },
    { name: "SubSysId", type: scalar("u32") },
    { name: "Revision", type: scalar("u32") },
    { name: "DedicatedVideoMemory", type: scalar("usize") },
    { name: "DedicatedSystemMemory", type: scalar("usize") },
    { name: "SharedSystemMemory", type: scalar("usize") },
    { name: "AdapterLuid", type: struct([{ name: "Low", type: scalar("u32") }, { name: "High", type: scalar("i32") }]) },
    { name: "Flags", type: scalar("u32") },
  ]),
  WIN64_FFI_LAYOUT_ABI,
);

function offsetOf(name: string): number {
  if (planned.kind !== "struct") throw new Error("not a struct");
  const field = planned.fields.find((candidate) => candidate.name === name);
  if (!field) throw new Error(`missing ${name}`);
  return field.offset;
}

test("DXGI_ADAPTER_DESC1 constants match the Win64 layout planner", () => {
  expect(planned.size).toBe(DXGI_ADAPTER_DESC1_SIZE);
  expect(offsetOf("Description")).toBe(DXGI_ADAPTER_DESC1_DESCRIPTION);
  expect(offsetOf("VendorId")).toBe(DXGI_ADAPTER_DESC1_VENDOR_ID);
  expect(offsetOf("DeviceId")).toBe(DXGI_ADAPTER_DESC1_DEVICE_ID);
  expect(offsetOf("DedicatedVideoMemory")).toBe(DXGI_ADAPTER_DESC1_DEDICATED_VIDEO_MEMORY);
  expect(offsetOf("Flags")).toBe(DXGI_ADAPTER_DESC1_FLAGS);
  expect(DXGI_ADAPTER_DESC1_DESCRIPTION_CHARS).toBe(128);
});

test("the same constants match the real dxgi.h compiled for x86_64-windows-gnu", () => {
  const probe = spawnSync("zig", ["version"], { encoding: "utf8" });
  if (probe.status !== 0) return; // sem zig neste host: o planejador acima ja cobre o layout
  const directory = mkdtempSync(join(tmpdir(), "dxgi-layout-"));
  try {
    const source = join(directory, "layout.c");
    writeFileSync(source, `#include <stddef.h>
#include <windows.h>
#include <dxgi.h>
_Static_assert(sizeof(DXGI_ADAPTER_DESC1) == ${DXGI_ADAPTER_DESC1_SIZE}, "size");
_Static_assert(offsetof(DXGI_ADAPTER_DESC1, Description) == ${DXGI_ADAPTER_DESC1_DESCRIPTION}, "Description");
_Static_assert(sizeof(((DXGI_ADAPTER_DESC1 *)0)->Description) == ${DXGI_ADAPTER_DESC1_DESCRIPTION_CHARS} * 2, "chars");
_Static_assert(offsetof(DXGI_ADAPTER_DESC1, VendorId) == ${DXGI_ADAPTER_DESC1_VENDOR_ID}, "VendorId");
_Static_assert(offsetof(DXGI_ADAPTER_DESC1, DeviceId) == ${DXGI_ADAPTER_DESC1_DEVICE_ID}, "DeviceId");
_Static_assert(offsetof(DXGI_ADAPTER_DESC1, DedicatedVideoMemory) == ${DXGI_ADAPTER_DESC1_DEDICATED_VIDEO_MEMORY}, "DedicatedVideoMemory");
_Static_assert(offsetof(DXGI_ADAPTER_DESC1, Flags) == ${DXGI_ADAPTER_DESC1_FLAGS}, "Flags");
`);
    const result = spawnSync("zig", ["cc", "-target", "x86_64-windows-gnu", "-c", source, "-o", join(directory, "layout.o")], { encoding: "utf8" });
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
