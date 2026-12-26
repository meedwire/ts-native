import { expect, test } from "bun:test";
import {
  array,
  pointer,
  planFfiLayout,
  planForeignVar,
  scalar,
  struct,
  utf8,
} from "./layout.ts";

test("ffi layout plans nested struct deterministically on lp64", () => {
  const point = struct(
    [
      { name: "x", type: scalar("i32") },
      { name: "y", type: scalar("i32") },
    ],
    "Point",
  );
  const line = struct(
    [
      { name: "start", type: point },
      { name: "end", type: point },
      { name: "label", type: pointer() },
    ],
    "Line",
  );

  const planned = planFfiLayout(line);
  expect(planned.kind).toBe("struct");
  if (planned.kind !== "struct") throw new Error("unreachable");
  expect(planned.align).toBe(8);
  expect(planned.size).toBe(24);
  expect(planned.fields.map((field) => [field.name, field.offset])).toEqual([
    ["start", 0],
    ["end", 8],
    ["label", 16],
  ]);
});

test("ffi layout plans arrays with element stride and struct padding", () => {
  const bytes = array(scalar("u16"), 3);
  const packet = struct(
    [
      { name: "tag", type: scalar("u8") },
      { name: "payload", type: bytes },
    ],
    "Packet",
  );

  const planned = planFfiLayout(packet);
  expect(planned.kind).toBe("struct");
  if (planned.kind !== "struct") throw new Error("unreachable");
  const payload = planned.fields[1];
  expect(payload?.offset).toBe(2);
  expect(payload?.layout.kind).toBe("array");
  if (!payload || payload.layout.kind !== "array") throw new Error("unreachable");
  expect(payload.layout.stride).toBe(2);
  expect(payload.layout.size).toBe(6);
  expect(planned.size).toBe(8);
});

test("ffi var plan keeps aggregates by borrowed address", () => {
  const globalPoint = planForeignVar(
    "origin",
    struct(
      [
        { name: "x", type: scalar("i32") },
        { name: "y", type: scalar("i32") },
      ],
      "Point",
    ),
  );
  const errnoLike = planForeignVar("errno", scalar("i32"));

  expect(globalPoint.accessKind).toBe("borrowed-address");
  expect(errnoLike.accessKind).toBe("direct-value");
});

test("ffi layout separa utf8 de ptr<u8> no planner", () => {
  const rawBytes = pointer(scalar("u8"));
  const cString = utf8();

  expect(planFfiLayout(rawBytes)).toEqual({
    kind: "pointer",
    semantic: "raw",
    size: 8,
    align: 8,
    to: {
      kind: "scalar",
      scalar: "u8",
      size: 1,
      align: 1,
    },
  });
  expect(planFfiLayout(cString)).toEqual({
    kind: "pointer",
    semantic: "utf8",
    size: 8,
    align: 8,
    to: undefined,
  });
});

test("ffi layout aceita i64 e u64 no universo canônico", () => {
  const pair = struct([
    { name: "left", type: scalar("i64") },
    { name: "right", type: scalar("u64") },
  ]);
  const planned = planFfiLayout(pair);
  expect(planned.kind).toBe("struct");
  if (planned.kind !== "struct") throw new Error("unreachable");
  expect(planned.size).toBe(16);
  expect(planned.align).toBe(8);
  expect(planned.fields.map((field) => [field.name, field.offset])).toEqual([
    ["left", 0],
    ["right", 8],
  ]);
});

test("ffi layout rejects duplicate struct fields", () => {
  expect(() =>
    planFfiLayout(
      struct([
        { name: "x", type: scalar("i32") },
        { name: "x", type: scalar("i32") },
      ]),
    ),
  ).toThrow("[ffi-layout] duplicate struct field: x");
});
