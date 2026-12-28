import { expect, test } from "bun:test";
import { liveAllocations } from "../../../testing/native-modules";
import { Authority, CA, CLIENT, OPENSSL, SERVER, nodeVerdicts, type Issued } from "../../../testing/authority";
const { Bytes } = await import("../bytes");
const { chainVerdict } = await import("./chain-verdict");

type Case = { label: string; key: string; chain: Issued[]; ca: Issued[] };

function bytes(source: Uint8Array): InstanceType<typeof Bytes> {
  const out = new Bytes(source.length);
  for (const byte of source) out.push(byte);
  return out;
}
function verdict(item: Case, purpose: "server" | "client"): string {
  const chain = item.chain.map((one) => bytes(one.der));
  const anchors = item.ca.map((one) => bytes(one.der));
  try {
    const code = chainVerdict(chain, anchors, Date.now(), purpose);
    // Node has no name for it (runtime/index.ts gives the same).
    return code === "KEYUSAGE_NO_CERTSIGN" ? "UNSPECIFIED" : code;
  }
  finally { for (const one of [...chain, ...anchors]) one.close(); }
}
/** Node's verdict on the same material, and no memory left behind. */
function sameAsNode(cases: Case[], purpose: "server" | "client"): void {
  const node = nodeVerdicts(cases.map((item) => ({ label: item.label, key: item.key,
    chain: item.chain.map((one) => one.certificate), ca: item.ca.map((one) => one.certificate) })), purpose);
  const before = liveAllocations();
  const ours = cases.map((item) => `${item.label}: ${verdict(item, purpose)}`);
  expect(ours).toEqual(cases.map((item, index) => `${item.label}: ${node[index]}`));
  expect(liveAllocations()).toBe(before);
}

test.skipIf(OPENSSL === undefined)("a server's chain gets the verdict Node gives", () => {
  const made = new Authority();
  const root = made.issue("root");
  const middle = made.issue("middle", { issuer: root });
  const leaf = made.issue("leaf", { issuer: middle, extensions: SERVER });
  const one = (name: string, options: Parameters<Authority["issue"]>[1]) => made.issue(name, { issuer: middle, extensions: SERVER, ...options });

  const fakeRoot = made.issue("fake-root", { subject: "/CN=root" });
  const fakeMiddle = made.issue("fake-middle", { subject: "/CN=middle", issuer: fakeRoot });
  const fakeLeaf = made.issue("fake-leaf", { issuer: fakeMiddle, extensions: SERVER });
  const selfSigned = made.issue("self", { extensions: SERVER });
  const expired = one("expired", { until: "20210101000000Z" });
  const early = one("early", { from: "20480101000000Z" });
  const oldRoot = made.issue("old-root", { until: "20210101000000Z" });
  const oldMiddle = made.issue("old-middle", { issuer: root, until: "20210101000000Z" });
  const notCa = one("not-ca", {});
  const byLeaf = made.issue("by-leaf", { issuer: notCa, extensions: SERVER });
  const noSignUsage = made.issue("no-sign", { issuer: root, extensions: ["basicConstraints=critical,CA:TRUE", "keyUsage=critical,cRLSign"] });
  const rootNoCa = made.issue("root-no-ca", { extensions: ["basicConstraints=critical,CA:FALSE"] });
  const shallowRoot = made.issue("shallow-root", { extensions: ["basicConstraints=critical,CA:TRUE,pathlen:0", CA[1]!] });
  const underShallow = made.issue("under-shallow", { issuer: shallowRoot });
  const clientMiddle = made.issue("client-middle", { issuer: root, extensions: [...CA, "extendedKeyUsage=clientAuth"] });
  const rollover = made.issue("rollover", { subject: "/CN=root", issuer: root });
  const crossed = made.issue("crossed", { subject: "/CN=root", issuer: oldRoot, reuseKey: root });
  // Authorities that systems trust have a negative number.
  const negative = made.issue("negative", { serial: "-0x11D4C2142BDE21EB579D53FB0C223BFF" });
  const under = (issuer: Issued) => made.issue(`under-${issuer.name}`, { issuer, extensions: SERVER });

  const item = (label: string, of: Issued, rest: Issued[], ca: Issued[]): Case => ({ label, key: of.key, chain: [of, ...rest], ca });
  sameAsNode([
    item("good", leaf, [middle], [root]),
    item("good, with the root sent", leaf, [middle, root], [root]),
    item("good, sent out of order", leaf, [root, middle], [root]),
    item("good, with a stranger in the middle", leaf, [selfSigned, middle], [root]),
    item("no authority", leaf, [middle], [selfSigned]),
    item("no authority, root sent", leaf, [middle, root], [selfSigned]),
    item("intermediate missing", leaf, [], [root]),
    item("only the intermediate is trusted", leaf, [], [middle]),
    item("the leaf itself is trusted", leaf, [], [leaf]),
    item("fake authority of the same names", fakeLeaf, [fakeMiddle, fakeRoot], [root]),
    item("fake intermediate, root not sent", fakeLeaf, [fakeMiddle], [root]),
    item("real intermediate, leaf of the fake one", fakeLeaf, [middle], [root]),
    item("self-signed", selfSigned, [], [root]),
    item("self-signed and trusted", selfSigned, [], [selfSigned]),
    item("expired", expired, [middle], [root]),
    item("expired and nobody's", expired, [], [root]),
    item("not yet valid", early, [middle], [root]),
    item("expired intermediate", under(oldMiddle), [oldMiddle], [root]),
    item("expired root", under(oldRoot), [], [oldRoot]),
    item("tampered leaf", made.tampered(leaf), [middle], [root]),
    item("tampered intermediate", leaf, [made.tampered(middle)], [root]),
    item("tampered root sent", leaf, [middle, made.tampered(root)], [root]),
    item("issued by a common certificate", byLeaf, [notCa, middle], [root]),
    item("issued by a CA without keyCertSign", under(noSignUsage), [noSignUsage], [root]),
    item("root that is not a CA", under(rootNoCa), [], [rootNoCa]),
    item("root with a negative serial number", under(negative), [], [negative]),
    item("leaf with a negative serial number", one("negative-leaf", { serial: "-5" }), [middle], [root]),
    item("leaf with the serial number 0", one("zero-leaf", { serial: "0" }), [middle], [root]),
    item("pathlen of the root", under(underShallow), [underShallow], [shallowRoot]),
    item("a client's certificate as a server", one("client-only", { extensions: CLIENT }), [middle], [root]),
    item("an authority for clients only", under(clientMiddle), [clientMiddle], [root]),
    item("a certificate that only signs others", one("sign-only", { extensions: [...SERVER, "keyUsage=critical,cRLSign"] }), [middle], [root]),
    item("same name, new key", under(rollover), [rollover], [root]),
    item("cross-certificate of an authority in the store", leaf, [middle, crossed], [root]),
    item("cross-certificate, old authority expired", leaf, [middle, crossed], [oldRoot]),
  ], "server");
}, 60_000);

test.skipIf(OPENSSL === undefined)("a client's chain gets the verdict Node gives", () => {
  const made = new Authority();
  const root = made.issue("root");
  const middle = made.issue("middle", { issuer: root });
  const client = made.issue("client", { issuer: middle, extensions: CLIENT });
  const server = made.issue("server", { issuer: middle, extensions: SERVER });
  const agreement = made.issue("encipher", { issuer: middle, extensions: [...CLIENT, "keyUsage=critical,keyEncipherment"] });
  sameAsNode([
    { label: "good", key: client.key, chain: [client, middle], ca: [root] },
    { label: "a server's certificate as a client", key: server.key, chain: [server, middle], ca: [root] },
    { label: "a key that does not sign", key: agreement.key, chain: [agreement, middle], ca: [root] },
    { label: "intermediate missing", key: client.key, chain: [client], ca: [root] },
  ], "client");
}, 60_000);
