/** Fault-injection contract for TLS 1.3 record allocations; native wire parity is a separate gate. */
import { strict as assert } from "node:assert";
import { resolve } from "node:path";
import { mock } from "bun:test";

const failure = new Error("INJECTED_ALLOCATION_FAILURE");
let failCopyAt = 0;
let copyCount = 0;
let failCapacity = 0;
let aesClosed = 0;
let lastInner: FakeBytes | null = null;
let lastCopy: FakeBytes | null = null;

class FakeBytes {
  values: number[] = [];
  closed = false;
  readonly policy: string;
  readonly capacity: number;
  constructor(capacity: number = 256, policy: string = "ordinary") {
    if (capacity === failCapacity) throw failure;
    this.capacity = capacity;
    this.policy = policy;
    if (policy === "erase" && capacity === 4) lastInner = this;
  }
  get length(): number { return this.values.length; }
  append(source: FakeBytes, start: number = 0, length: number = -1): void {
    const end = length === -1 ? source.length : start + length;
    if (this.length + end - start > this.capacity) throw new Error("FAKE_BUFFER_GROWTH");
    for (let index = start; index < end; index++) this.values.push(source.at(index));
  }
  push(value: number): void {
    if (this.length === this.capacity) throw new Error("FAKE_BUFFER_GROWTH");
    this.values.push(value);
  }
  at(index: number): number { return this.values[index] ?? 0; }
  close(): void { this.closed = true; }
}

class FakeAes128 {
  constructor(_key: FakeBytes) {}
  close(): void { aesClosed++; }
}

function copyBytes(source: FakeBytes, start: number = 0, length: number = -1,
  policy: string = "ordinary"): FakeBytes {
  copyCount++;
  if (copyCount === failCopyAt) throw failure;
  const count = length === -1 ? source.length - start : length;
  const out = new FakeBytes(Math.max(1, count), policy);
  out.append(source, start, count);
  lastCopy = out;
  return out;
}

mock.module(resolve("packages/ts-native-compiler/src/features/tls/runtime/core/bytes.ts"), () => ({ Bytes: FakeBytes }));
mock.module(resolve("packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto.ts"), () => ({
  Aes128: FakeAes128,
  copyBytes,
  gcmOpen: () => { throw new Error("UNEXPECTED_GCM_OPEN"); },
  gcmSeal: () => { throw new Error("UNEXPECTED_GCM_SEAL"); },
  setByte: () => { throw new Error("UNEXPECTED_SET_BYTE"); },
  wipe: (bytes: FakeBytes) => bytes.close(),
}));
const { Tls13Traffic } = await import("../../packages/ts-native-compiler/src/features/tls/runtime/core/tls13/records.ts");

type TrafficBytes = ConstructorParameters<typeof Tls13Traffic>[0];
function bytes(values: number[]): TrafficBytes {
  const out = new FakeBytes(values.length);
  out.values = values;
  return out as unknown as TrafficBytes;
}
function reset(): void {
  failCopyAt = 0;
  copyCount = 0;
  failCapacity = 0;
  aesClosed = 0;
  lastInner = null;
  lastCopy = null;
}
function requireBuffer(value: FakeBytes | null): FakeBytes {
  if (value === null) throw new Error("EXPECTED_OWNED_BUFFER");
  return value;
}
function innerBuffer(): FakeBytes { return requireBuffer(lastInner); }
function copiedBuffer(): FakeBytes { return requireBuffer(lastCopy); }
const key = bytes(Array(16).fill(1));
const iv = bytes(Array(12).fill(2));

reset();
failCopyAt = 1;
assert.throws(() => new Tls13Traffic(key, iv), error => error === failure);
assert.equal(aesClosed, 1, "AES schedule must close if IV copy fails");

reset();
const writer = new Tls13Traffic(key, iv);
failCapacity = 5;
assert.throws(() => writer.seal(23, bytes([65, 66, 67])), error => error === failure);
assert.equal(innerBuffer().closed, true, "plaintext copy must close if header allocation fails");
assert.equal(innerBuffer().policy, "erase", "plaintext copy must erase on release");
assert.equal(innerBuffer().capacity, 4, "plaintext plus content type must fit one allocation");
assert.equal(writer.failed, true);
writer.close();

reset();
const reader = new Tls13Traffic(key, iv);
const copyBeforeOpen = copyCount;
failCopyAt = copyBeforeOpen + 2;
assert.throws(() => reader.open(bytes([23, 3, 3, 0, 17, ...Array(17).fill(0)])),
  error => error === failure);
assert.equal(copiedBuffer().closed, true, "header must close if ciphertext copy fails");
assert.equal(reader.failed, true);
reader.close();

console.log("TLS13_RECORD_OWNERSHIP_PASS");
