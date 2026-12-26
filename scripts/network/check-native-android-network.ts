/**
 * Android arm64 (bionic) acceptance on a real adb device: the crypto engines against
 * Node, and the TLS, HTTPS and HTTP/2 features with both sides on the device. Skips
 * with a message when no device is attached.
 */
import assert from "node:assert/strict";
import { createCipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { androidDevice, buildAndroidExecutable, runOnDevice } from "../android/native-android-device";

let device: string;
try { device = androidDevice(); }
catch { console.log("ANDROID_NETWORK_SKIPPED no adb device"); process.exit(0); }
const output = resolve("out/android/network");
mkdirSync(output, { recursive: true });

// ---- crypto engines ---------------------------------------------------------
{
  const arch = "arm64";
  const calls: string[] = [];
  const expected: string[] = [];
  for (const length of [0, 1, 55, 56, 64, 119, 1000]) {
    const key = randomBytes(length % 3 === 0 ? 80 : 32);
    const message = randomBytes(length);
    calls.push(`runHash("${key.toString("hex")}", "${message.toString("hex")}");`);
    expected.push("HASH " + createHash("sha256").update(message).digest("hex") + " " +
      createHmac("sha256", key).update(message).digest("hex"));
  }
  for (const length of [0, 15, 16, 17, 1000, 16385]) {
    const key = randomBytes(16); const nonce = randomBytes(12); const aad = randomBytes(13); const plain = randomBytes(length);
    const cipher = createCipheriv("aes-128-gcm", key, nonce).setAAD(aad);
    const sealed = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
    calls.push(`runGcm("${key.toString("hex")}", "${nonce.toString("hex")}", "${aad.toString("hex")}", "${plain.toString("hex")}");`);
    expected.push("GCM " + sealed.toString("hex") + " opened=true tamper=true");
  }
  const entry = resolve(output, `engines-entry-${arch}.ts`);
  writeFileSync(entry, 'import { reportEngine, runGcm, runHash } from "../../../fixtures/checks/native-https/crypto_engines";\n' +
    'import { console } from "native:console";\n' + ["reportEngine();", ...calls, 'console.log("CRYPTO_ENGINES_DONE");'].join("\n") + "\n");
  const executable = buildAndroidExecutable(entry, resolve(output, "engines-" + arch), arch);
  for (const software of [false, true]) {
    const run = runOnDevice(device, executable, software ? "NTSC_CRYPTO_SOFTWARE=1" : "");
    assert.equal(run.exit, 0, run.stdout.slice(-2000));
    const lines = run.stdout.trim().split("\n");
    const engine = software ? "aes=software sha256=software" : "aes=hardware sha256=hardware";
    assert.equal(lines[0], "ENGINE " + engine);
    expected.forEach((line, index) => assert.equal(lines[index + 1], line, `android ${arch} ${engine} case ${index}`));
    console.log(`ANDROID_CRYPTO_ENGINES_PASS arch=${arch} ${engine}`);
  }
}

// ---- the network features, both sides on the device --------------------------
const matrix: { features: { fixture: string; optLevel?: string; assertions: { stdoutOrdered?: string[] } }[] } = JSON.parse(readFileSync("feature-matrix.json", "utf8"));
{
  const arch = "arm64";
  for (const name of ["native-tls/tls_echo", "native-tls/tls_key_update_before_limit", "native-https/https_basic", "native-http2/http2_node_api"]) {
    const fixture = `fixtures/checks/${name}.ts`, expected = matrix.features.find((one) => one.fixture === fixture)?.assertions.stdoutOrdered ?? [];
    assert.ok(expected.length > 0, fixture + " has no expected output in the matrix");
    const entry = resolve(output, name.replace("/", "-") + "-" + arch + ".ts");
    writeFileSync(entry, `import ${JSON.stringify(resolve(fixture))};\n`);
    const run = runOnDevice(device, buildAndroidExecutable(entry, entry.slice(0, -3), arch), "");
    assert.equal(run.exit, 0, run.stdout.slice(-2000));
    let from = 0;
    for (const line of expected) {
      const at = run.stdout.indexOf(line, from);
      assert.ok(at >= 0, `${name} ${arch}: missing ${line}\n${run.stdout.slice(-2000)}`);
      from = at + line.length;
    }
    console.log(`ANDROID_FEATURE_PASS arch=${arch} ${name}`);
  }
}
console.log("ANDROID_NETWORK_PASS device=" + device + " arch=arm64");
