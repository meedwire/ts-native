/** Every gate of the crypto and TLS core, one after the other. */
import { mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

mkdirSync("out/network-modules", { recursive: true });
const checks: string[][] = [
  ["scripts/crypto/check-native-random.ts"],
  ["scripts/crypto/check-native-aes-sbox-boolean.ts"],
  ["scripts/crypto/check-native-ghash-raw.ts"],
  ["scripts/crypto/check-native-crypto-kernels.ts"],
  ["scripts/crypto/check-native-crypto-engines.ts"],
  ["scripts/network/check-native-tls13-handshake-ownership.ts"],
  ["scripts/compiler/check-native-typed-ptr.ts"],
  ["scripts/compiler/check-native-abi-raw-import.ts"],
  ["scripts/compiler/check-native-abi-c-registration.ts"],
  ["scripts/compiler/check-native-abi-raw-signed-comparison.ts"],
  ["scripts/compiler/check-native-abi-raw-compound-arithmetic.ts"],
  ["scripts/compiler/check-native-optional-method-finally.ts"],
  ["scripts/crypto/check-native-secret-hash-owner.ts"],
  ["scripts/network/check-native-tls13-record-ownership.ts"],
  ["scripts/crypto/check-native-x25519.ts"],
  ["scripts/network/check-native-x509.ts"],
  ["scripts/crypto/check-native-rsa.ts"],
  ["scripts/crypto/check-native-ecdsa-p256.ts"],
  ["scripts/crypto/check-rsa-modpow-raw-candidate.ts"],
  ["scripts/crypto/check-rsa-sign-ct.ts", "2048"],
  ["scripts/crypto/check-rsa-sign-ct.ts", "4096"],
  ["scripts/crypto/check-rsa-sign-ct-asm.ts", "2048"],
  ["scripts/crypto/check-rsa-sign-ct-asm.ts", "4096"],
  ["scripts/crypto/check-rsa-sign-ct-rng-failure.ts"],
  ["scripts/crypto/check-rsa-sign-ct-finally.ts"],
  ["scripts/crypto/check-rsa-private-bitlength.ts"],
  ["scripts/crypto/check-rsa-private-width.ts"],
  ["scripts/network/tls13_trust_chain_check.ts"],
  ["scripts/network/check-native-tls13-certificate.ts"],
  ["scripts/network/check-native-tls13.ts"],
  ["scripts/network/check-native-tls13-keyupdate.ts"],
  ["scripts/network/check-native-android-network.ts"],
];
for (const args of checks) {
  const result = spawnSync("bun", ["run", ...args], { encoding: "utf8", timeout: 240000, maxBuffer: 2097152 });
  const name = args.join("-").replaceAll("/", "-");
  const output = result.stdout + result.stderr;
  writeFileSync(`out/network-modules/${name}.log`, output);
  if (result.status !== 0) throw new Error(`${args.join(" ")}: ${result.error?.message ?? output.slice(-2000)}`);
  console.log(`PASS ${args.join(" ")}`);
}
console.log("NATIVE_NETWORK_PASS");
