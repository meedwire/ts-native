/**
 * Certificates for the TLS tests, made by the local OpenSSL (never by the code under test) in a folder that goes away with the process,
 * and what Node says of the same material: the reference for every verdict.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** OpenSSL 3.4 or later (`-not_before`); the LibreSSL of macOS does not do. */
export const OPENSSL = ["/opt/homebrew/bin/openssl", "/usr/local/bin/openssl", "openssl"].find((path) => {
  const version = /^OpenSSL (\d+)\.(\d+)/.exec(spawnSync(path, ["version"], { encoding: "utf8" }).stdout ?? "");
  return version !== null && Number(version[1]) * 100 + Number(version[2]) >= 304;
});

export type KeyKind = "p256" | "p384" | "p521" | "rsa" | "rsa3072" | "ed25519";
const KEY_ARGUMENTS: Record<KeyKind, string[]> = {
  p256: ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256"],
  p384: ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-384"],
  p521: ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-521"],
  rsa: ["-newkey", "rsa:2048"],
  rsa3072: ["-newkey", "rsa:3072"],
  ed25519: ["-newkey", "ed25519"],
};

export interface Issued { name: string; certificate: string; key: string; certificateFile: string; keyFile: string; der: Uint8Array }
export interface IssueOptions {
  issuer?: Issued;
  key?: KeyKind;
  /** Signs with the key of another certificate (the same name under a new certificate). */
  reuseKey?: Issued;
  subject?: string;
  extensions?: string[];
  from?: string;
  until?: string;
  digest?: "sha256" | "sha384" | "sha512" | "sha1";
  pss?: boolean;
  serial?: string;
}

export const CA = ["basicConstraints=critical,CA:TRUE", "keyUsage=critical,keyCertSign,cRLSign"];
export const SERVER = ["basicConstraints=critical,CA:FALSE", "subjectAltName=DNS:localhost,IP:127.0.0.1", "extendedKeyUsage=serverAuth"];
export const CLIENT = ["basicConstraints=critical,CA:FALSE", "extendedKeyUsage=clientAuth"];

export function derOf(pem: string): Uint8Array {
  return Uint8Array.from(Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ""), "base64"));
}
export function pemOf(der: Uint8Array): string {
  return `-----BEGIN CERTIFICATE-----\n${Buffer.from(der).toString("base64").replace(/(.{64})/g, "$1\n").trimEnd()}\n-----END CERTIFICATE-----\n`;
}

export class Authority {
  readonly folder = mkdtempSync(join(tmpdir(), "ts-native-tls-"));
  constructor() { process.on("exit", () => rmSync(this.folder, { recursive: true, force: true })); }

  issue(name: string, options: IssueOptions = {}): Issued {
    const certificateFile = join(this.folder, `${name}.pem`);
    const keyFile = options.reuseKey?.keyFile ?? join(this.folder, `${name}.key`);
    const run = spawnSync(OPENSSL!, [
      "req", "-x509", "-nodes", "-config", "/dev/null", "-subj", options.subject ?? `/CN=${name}`, `-${options.digest ?? "sha256"}`,
      ...(options.reuseKey === undefined ? [...KEY_ARGUMENTS[options.key ?? "p256"], "-keyout", keyFile] : ["-new", "-key", keyFile]),
      ...(options.issuer === undefined ? [] : ["-CA", options.issuer.certificateFile, "-CAkey", options.issuer.keyFile]),
      ...(options.pss ? ["-sigopt", "rsa_padding_mode:pss", "-sigopt", "rsa_pss_saltlen:digest"] : []),
      ...(options.serial === undefined ? [] : ["-set_serial", options.serial]),
      "-not_before", options.from ?? "20200101000000Z", "-not_after", options.until ?? "20491231000000Z",
      ...(options.extensions ?? CA).flatMap((extension) => ["-addext", extension]),
      "-out", certificateFile,
    ], { encoding: "utf8" });
    if (run.status !== 0) throw new Error(`openssl req ${name}: ${run.stderr}`);
    const certificate = readFileSync(certificateFile, "utf8");
    return { name, certificate, key: readFileSync(keyFile, "utf8"), certificateFile, keyFile, der: derOf(certificate) };
  }

  /** The same certificate with one bit of its signature changed. */
  tampered(of: Issued): Issued {
    const der = Uint8Array.from(of.der);
    der[der.length - 1]! ^= 1;
    const certificateFile = join(this.folder, `${of.name}-tampered.pem`);
    const certificate = pemOf(der);
    writeFileSync(certificateFile, certificate);
    return { ...of, der, certificate, certificateFile };
  }
}

export interface ChainCase { label: string; key: string; chain: string[]; ca: string[] }

/** Node's `authorizationError` (or "") for each chain: a real handshake with a server that presents it. */
export function nodeVerdicts(cases: ChainCase[], role: "server" | "client" = "server"): string[] {
  const program = `
    const tls = require("node:tls");
    const { cases, role, own } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    const one = (item) => new Promise((done) => {
      const proof = { key: item.key, cert: item.chain.join("") };
      const verdict = { rejectUnauthorized: false, ca: item.ca };
      const server = tls.createServer(role === "server" ? proof : { ...own, ...verdict, requestCert: true }, (socket) => {
        if (role === "client") answer(socket);
        socket.on("error", () => {}); socket.end();
      });
      const answer = (socket) => { done(String(socket.authorizationError ?? "")); server.close(); };
      server.on("tlsClientError", (error) => { done("server: " + error.code); server.close(); });
      server.listen(0, "127.0.0.1", () => {
        const client = tls.connect({ port: server.address().port, checkServerIdentity: () => undefined, rejectUnauthorized: false,
          ...(role === "server" ? verdict : proof) }, () => { if (role === "server") answer(client); client.end(); });
        client.on("error", (error) => { done("client: " + error.code); server.close(); });
      });
    });
    (async () => { const out = []; for (const item of cases) out.push(await one(item)); console.log(JSON.stringify(out)); })();`;
  const own = role === "client" ? { key: cases[0]!.key, cert: cases[0]!.chain[0] } : {};
  const run = spawnSync("node", ["-e", program], { input: JSON.stringify({ cases, role, own }), encoding: "utf8" });
  if (run.status !== 0) throw new Error(run.stderr);
  return JSON.parse(run.stdout) as string[];
}
