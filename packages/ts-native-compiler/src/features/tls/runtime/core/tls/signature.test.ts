/** Certificates of every kind of key and hash this TLS checks, made by OpenSSL: each holds as made and fails when changed. */
import { expect, test } from "bun:test";
import { liveAllocations } from "../../../testing/native-modules";
import { Authority, OPENSSL, SERVER, nodeVerdicts, type Issued } from "../../../testing/authority";
import { owned } from "../../../testing/core-peer";
const { chainVerdict } = await import("./chain-verdict");

type Kind = { key: "p256" | "p384" | "p521" | "rsa" | "rsa3072" | "ed25519"; digest: "sha256" | "sha384" | "sha512" | "sha1"; pss?: boolean };
const checked: Kind[] = [
  { key: "p256", digest: "sha256" }, { key: "p256", digest: "sha384" }, { key: "p256", digest: "sha512" },
  { key: "p384", digest: "sha256" }, { key: "p384", digest: "sha384" }, { key: "p384", digest: "sha512" },
  { key: "p521", digest: "sha256" }, { key: "p521", digest: "sha384" }, { key: "p521", digest: "sha512" },
  { key: "rsa", digest: "sha256" }, { key: "rsa", digest: "sha384" }, { key: "rsa", digest: "sha512" }, { key: "rsa3072", digest: "sha384" },
  { key: "rsa", digest: "sha256", pss: true }, { key: "rsa", digest: "sha384", pss: true }, { key: "rsa", digest: "sha512", pss: true },
];

function verdict(chain: Issued[], root: Issued): string {
  const presented = chain.map((one) => owned(one.der));
  const anchors = [owned(root.der)];
  try { return chainVerdict(presented, anchors, Date.now(), "server"); }
  finally { for (const one of [...presented, ...anchors]) one.close(); }
}

test.skipIf(OPENSSL === undefined)("each signature holds, and no changed one does", () => {
  const made = new Authority();
  const chains = checked.map((kind, index) => {
    const root = made.issue(`root-${index}`, { key: kind.key });
    return { label: JSON.stringify(kind), root, leaf: made.issue(`leaf-${index}`, { issuer: root, extensions: SERVER, digest: kind.digest, pss: kind.pss }) };
  });
  const cases = chains.flatMap(({ label, root, leaf }) => [
    { label, root, leaf },
    { label: `${label} changed`, root, leaf: made.tampered(leaf) },
  ]);
  const node = nodeVerdicts(cases.map((one) => ({ label: one.label, key: one.leaf.key, chain: [one.leaf.certificate], ca: [one.root.certificate] })), "server");
  const before = liveAllocations();
  expect(cases.map((one) => `${one.label}: ${verdict([one.leaf], one.root)}`)).toEqual(cases.map((one, index) => `${one.label}: ${node[index]}`));
  expect(node.filter((code) => code === "").length).toBe(checked.length);
  expect(liveAllocations()).toBe(before);
}, 60_000);

test.skipIf(OPENSSL === undefined)("what is not checked never holds", () => {
  const made = new Authority();
  const old = made.issue("old", { key: "rsa" });
  const edwards = made.issue("edwards", { key: "ed25519" });
  expect(verdict([made.issue("sha1", { issuer: old, extensions: SERVER, digest: "sha1" })], old)).not.toBe("");
  expect(verdict([made.issue("under-edwards", { issuer: edwards, extensions: SERVER })], edwards)).not.toBe("");
});
