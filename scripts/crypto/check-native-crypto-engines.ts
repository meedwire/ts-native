/**
 * tls/crypto against Node on both Darwin architectures and both engines: the
 * CPU kernels (native:crypto) and the TS implementations forced with
 * NTSC_CRYPTO_SOFTWARE. SHA-256/HMAC over lengths around the padding
 * boundaries, AES-128-GCM seal/open with AAD, a flipped tag bit rejected, and
 * the same error codes for a closed key, a closed input, and an input whose
 * padded form would exceed MAX_BYTES (the largest accepted one is hashed).
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createCipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildNativeNetwork, type NativeNetworkArch } from "../network/native-network-build";

const calls: string[] = [];
const expected: string[] = [];
for (const length of [0, 1, 55, 56, 63, 64, 65, 119, 120, 127, 128, 1000, 4096]) {
  const key = randomBytes(length % 3 === 0 ? 80 : 32);
  const message = randomBytes(length);
  calls.push(`runHash("${key.toString("hex")}", "${message.toString("hex")}");`);
  expected.push("HASH " + createHash("sha256").update(message).digest("hex") + " " +
    createHmac("sha256", key).update(message).digest("hex"));
}
for (const length of [0, 1, 15, 16, 17, 63, 64, 65, 1000, 16385]) {
  const key = randomBytes(16);
  const nonce = randomBytes(12);
  const aad = randomBytes(length % 5 === 0 ? 5 : 13);
  const plain = randomBytes(length);
  const cipher = createCipheriv("aes-128-gcm", key, nonce).setAAD(aad);
  const sealed = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  calls.push(`runGcm("${key.toString("hex")}", "${nonce.toString("hex")}", "${aad.toString("hex")}", "${plain.toString("hex")}");`);
  expected.push("GCM " + sealed.toString("hex") + " opened=true tamper=true");
}

calls.push("runMisuse();");
expected.push("MISUSE seal=TLS_AES_BLOCK open=TLS_AES_BLOCK block=TLS_AES_BLOCK hash=HTTP_BYTES_RANGE limit=HTTP_BODY_LIMIT " +
  "largest=" + createHash("sha256").update(Buffer.alloc(1048576 - 9, 165)).digest("hex"));

const output = resolve("out/network-modules/crypto-engines");
mkdirSync(output, { recursive: true });
const entry = resolve(output, "entry.ts");
writeFileSync(entry, 'import { reportEngine, runGcm, runHash, runMisuse } from "../../../fixtures/checks/native-https/crypto_engines";\n' +
  'import { console } from "native:console";\n' +
  ["reportEngine();", ...calls, 'console.log("CRYPTO_ENGINES_DONE");'].join("\n") + "\n");
for (const arch of ["arm64", "x86_64"] satisfies NativeNetworkArch[]) {
  const executable = resolve(output, "engines-" + arch);
  buildNativeNetwork(entry, executable, arch);
  for (const software of [false, true]) {
    const env = { ...process.env };
    if (software) env.NTSC_CRYPTO_SOFTWARE = "1";
    else delete env.NTSC_CRYPTO_SOFTWARE;
    const run = spawnSync("arch", ["-" + arch, executable], { encoding: "utf8", env, timeout: 300000, maxBuffer: 8388608 });
    assert.equal(run.status, 0, run.stderr + run.stdout.slice(-2000));
    const lines = run.stdout.trim().split("\n");
    const engine = software ? "aes=software sha256=software" :
      arch === "arm64" ? "aes=hardware sha256=hardware" : "aes=hardware sha256=software";
    assert.equal(lines[0], "ENGINE " + engine, arch);
    assert.equal(lines.length, expected.length + 2, arch + " output shape");
    expected.forEach((line, index) => assert.equal(lines[index + 1], line, `${arch} ${engine} case ${index}`));
    assert.equal(lines.at(-1), "CRYPTO_ENGINES_DONE");
    console.log(`CRYPTO_ENGINES_PASS arch=${arch} ${engine}`);
  }
}
