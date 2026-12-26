/** Fault injection at TLS 1.3 handshake allocation boundaries. */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { mock } from "bun:test";

Object.defineProperty(String.prototype, "byteAt", {
  value(this: string, index: number): number { return this.charCodeAt(index); },
});

const failure = new Error("INJECTED_ALLOCATION_FAILURE");
let allocation = 0;
let failAt = 0;
let failTraffic = false;
let allocated: FakeBytes[] = [];

class FakeBytes {
  length = 0;
  closed = false;
  erased = false;
  readonly capacity: number;
  readonly policy: string;

  constructor(capacity: number = 256, policy: string = "ordinary") {
    allocation++;
    if (allocation === failAt) throw failure;
    this.capacity = capacity;
    this.policy = policy;
    allocated.push(this);
  }

  append(source: FakeBytes, start: number = 0, length: number = -1): void {
    this.length += length === -1 ? source.length - start : length;
  }

  push(_value: number): void { this.length++; }
  at(_index: number): number { return 0; }
  close(): void {
    if (this.policy === "erase") this.erased = true;
    this.closed = true;
  }
}

function bytesFromText(value: string): FakeBytes {
  const bytes = new FakeBytes(Math.max(1, value.length));
  bytes.length = value.length;
  return bytes;
}

function zeroBytes(length: number, policy: string = "ordinary"): FakeBytes {
  const bytes = new FakeBytes(Math.max(1, length), policy);
  bytes.length = length;
  return bytes;
}

function wipe(bytes: FakeBytes): void { bytes.erased = true; bytes.close(); }

mock.module("native:string", () => ({}));
mock.module(resolve("packages/ts-native-compiler/src/features/tls/runtime/core/bytes.ts"), () => ({ Bytes: FakeBytes, bytesFromText }));
mock.module(resolve("packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto.ts"), () => ({
  zeroBytes,
  wipe,
  hmacSha256: () => zeroBytes(32, "erase"),
  sha256: () => zeroBytes(32, "erase"),
  constantTimeEqual: () => true,
  copyBytes: (source: FakeBytes) => zeroBytes(source.length),
}));
mock.module(resolve("packages/ts-native-compiler/src/features/tls/runtime/core/tls13/records.ts"), () => ({
  Tls13Traffic: class {
    constructor(_key: FakeBytes, _iv: FakeBytes) {
      if (failTraffic) throw failure;
    }
  },
}));

const { trafficKey, hkdfExpand, hkdfExpandLabel } =
  await import("../../packages/ts-native-compiler/src/features/tls/runtime/core/tls13/key-schedule");
const { trafficFromSecret } = await import("../../packages/ts-native-compiler/src/features/tls/runtime/core/tls13/traffic-factory");
const { serverHello, encryptedExtensions } =
  await import("../../packages/ts-native-compiler/src/features/tls/runtime/core/tls13/server-handshake");
const { finishedData } = await import("../../packages/ts-native-compiler/src/features/tls/runtime/core/tls13/finished");

type RealBytes = Parameters<typeof trafficKey>[0];
const secret = zeroBytes(32, "erase") as unknown as RealBytes;
const empty = zeroBytes(0) as unknown as RealBytes;
const random = zeroBytes(32) as unknown as RealBytes;

function reset(failureIndex: number): void {
  allocation = 0;
  failAt = failureIndex;
  failTraffic = false;
  allocated = [];
}

function assertReleased(label: string): void {
  assert.ok(allocated.length > 0, label + " must allocate before failure");
  for (const bytes of allocated) assert.equal(bytes.closed, true, label + " leaked an owned buffer");
}

reset(0);
const key = trafficKey(secret) as unknown as FakeBytes;
const keyAllocations = allocation;
assert.equal(key.length, 16);
wipe(key);
assertReleased("trafficKey calibration");

reset(keyAllocations + 1);
assert.throws(() => trafficFromSecret(secret), error => error === failure);
const derivedKey = allocated.find(bytes => bytes.length === 16);
assert.ok(derivedKey, "derived AES key must exist before IV failure");
assert.equal(derivedKey.erased, true, "derived AES key must be erased if IV derivation fails");
assertReleased("trafficIv failure");

reset(0);
failTraffic = true;
assert.throws(() => trafficFromSecret(secret), error => error === failure);
assert.equal(allocated.find(bytes => bytes.length === 16)?.erased, true);
assert.equal(allocated.find(bytes => bytes.length === 12)?.erased, true);
assertReleased("traffic constructor failure");

reset(2);
assert.throws(() => hkdfExpand(secret, empty, 16), error => error === failure);
assert.equal(allocated[0]?.policy, "erase", "HKDF output must own erased secret storage");
assertReleased("hkdfExpand second allocation");

reset(2);
assert.throws(() => hkdfExpandLabel(secret, "key", empty, 16), error => error === failure);
assertReleased("hkdfExpandLabel info allocation");

reset(2);
assert.throws(() => finishedData(secret, empty), error => error === failure);
assertReleased("Finished transcript-hash allocation");

reset(2);
assert.throws(() => serverHello(random, empty, random), error => error === failure);
assertReleased("ServerHello extension allocation");

for (const index of [2, 3, 4]) {
  reset(index);
  assert.throws(() => encryptedExtensions("h2"), error => error === failure);
  assertReleased("EncryptedExtensions allocation " + index);
}

console.log("TLS13_HANDSHAKE_OWNERSHIP_PASS");
