/** One native:crypto kernel call per function; prints the output bytes for scripts/crypto/check-native-crypto-kernels.ts. */
import { console } from "native:console";
import { crypto } from "native:crypto";
import { mem } from "native:mem";
import { buffer, fromHexBuffer, releaseBuffer, toHex } from "./kernel_io";

export function reportCapabilities(): void {
  console.log("CAPS aes=" + crypto.hasAes() + " sha256=" + crypto.hasSha256());
}

export function runExpand(keyHex: string): void {
  const key = fromHexBuffer(keyHex);
  const schedule = buffer(176);
  crypto.aes128ExpandKey(key, schedule);
  console.log("EXPAND " + toHex(schedule, 176));
  releaseBuffer(schedule);
  releaseBuffer(key);
}

export function runBlock(keyHex: string, blockHex: string, inPlace: boolean): void {
  const key = fromHexBuffer(keyHex);
  const schedule = buffer(176);
  crypto.aes128ExpandKey(key, schedule);
  const input = fromHexBuffer(blockHex);
  const output = inPlace ? input : buffer(16);
  crypto.aes128EncryptBlock(schedule, input, output);
  console.log("BLOCK " + toHex(output, 16));
  if (!inPlace) releaseBuffer(output);
  releaseBuffer(input);
  releaseBuffer(schedule);
  releaseBuffer(key);
}

export function runCtr(keyHex: string, counterHex: string, inputHex: string): void {
  const key = fromHexBuffer(keyHex);
  const schedule = buffer(176);
  crypto.aes128ExpandKey(key, schedule);
  const counter = fromHexBuffer(counterHex);
  const length = inputHex.length / 2;
  const input = fromHexBuffer(inputHex);
  // One guard byte past the end: the kernel must not write beyond `length`.
  const data = buffer(length + 1);
  mem.copy(data, input, length);
  mem.writeU8(data, length, 165);
  crypto.aes128Ctr(schedule, counter, data, length);
  console.log("CTR " + toHex(data, length) + " " + toHex(counter, 16) + " guard=" + mem.readU8(data, length));
  releaseBuffer(data);
  releaseBuffer(input);
  releaseBuffer(counter);
  releaseBuffer(schedule);
  releaseBuffer(key);
}

export function runGhash(hHex: string, accHex: string, dataHex: string): void {
  const h = fromHexBuffer(hHex);
  const acc = fromHexBuffer(accHex);
  const data = fromHexBuffer(dataHex);
  crypto.ghash(h, acc, data, dataHex.length / 2);
  console.log("GHASH " + toHex(acc, 16));
  releaseBuffer(data);
  releaseBuffer(acc);
  releaseBuffer(h);
}

export function runSha256(stateHex: string, dataHex: string): void {
  const state = fromHexBuffer(stateHex);
  const data = fromHexBuffer(dataHex);
  crypto.sha256Blocks(state, data, dataHex.length / 128);
  console.log("SHA256 " + toHex(state, 32));
  releaseBuffer(data);
  releaseBuffer(state);
}
