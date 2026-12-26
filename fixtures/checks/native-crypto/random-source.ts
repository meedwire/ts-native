// The generator of the system: nothing repeats, a zero is as common as any other byte.
import "native:string";
import { console } from "native:console";
import { randomBytes, randomInt, randomUUID } from "native:crypto";
import { Set } from "native:set";

const seen = new Set<string>();
let repeated = 0, zeros = 0, bytes = 0;
for (let i = 0; i < 2000; i++) {
  const one = randomBytes(1 + i % 700);
  for (const byte of one) { bytes++; if (byte === 0) zeros++; }
  if (one.byteLength >= 16) { const text = one.toString("hex"); if (seen.has(text)) repeated++; seen.add(text); }
}
console.log("repeated", repeated, "zeros", zeros > bytes / 256 * 0.8 && zeros < bytes / 256 * 1.2, "uuid", /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(randomUUID()), randomInt(1, 7) < 7);
