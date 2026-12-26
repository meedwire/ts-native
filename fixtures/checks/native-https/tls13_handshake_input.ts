import { console } from "native:console";
import { Bytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { HandshakeInput } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls13/handshake-input";

function byteSequence(values: number[]): Bytes {
  const result = new Bytes(values.length);
  for (let index = 0; index < values.length; index++) result.push(values[index]);
  return result;
}

function expectMessage(actual: Bytes | null, expected: number[]): void {
  if (actual === null || actual.length !== expected.length) throw new Error("TLS13_HANDSHAKE_MESSAGE_LENGTH");
  try {
    for (let index = 0; index < expected.length; index++) {
      if (actual.at(index) !== expected[index]) throw new Error("TLS13_HANDSHAKE_MESSAGE_BYTE");
    }
  } finally { actual.close(); }
}

function expectRejected(input: HandshakeInput, fragment: Bytes, expected: string): void {
  let rejected = false;
  try { input.feed(fragment); input.next(); }
  catch (error) {
    if (error instanceof Error && error.message === expected) rejected = true;
    else throw error;
  } finally { fragment.close(); input.close(); }
  if (!rejected) throw new Error("TLS13_HANDSHAKE_ACCEPTED_INVALID_INPUT");
}

function run(): void {
  const input = new HandshakeInput();
  const header = byteSequence([8, 0]);
  const remainder = byteSequence([0, 2, 33, 44, 20, 0, 0, 1, 55]);
  try {
    input.feed(header);
    if (input.next() !== null) throw new Error("TLS13_HANDSHAKE_EARLY_HEADER");
    input.feed(remainder);
    expectMessage(input.next(), [8, 0, 0, 2, 33, 44]);
    expectMessage(input.next(), [20, 0, 0, 1, 55]);
    if (input.next() !== null) throw new Error("TLS13_HANDSHAKE_EXTRA_MESSAGE");
  } finally { header.close(); remainder.close(); input.close(); }

  const oversized = new HandshakeInput();
  expectRejected(oversized, byteSequence([11, 1, 0, 0]), "TLS13_HANDSHAKE_LIMIT");
  console.log("TLS13_HANDSHAKE_INPUT_PASS");
}

run();
