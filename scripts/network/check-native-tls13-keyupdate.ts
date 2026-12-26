/**
 * KeyUpdate interop of native:tls with OpenSSL, an implementation independent of ours, on
 * both architectures. Server: `openssl s_client` sends a KeyUpdate that
 * requests one back, then a request; the native server must read it under the
 * new key and answer with its own KeyUpdate. Client: `openssl s_server` does
 * the same to the native client before writing the response.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createTcpServer } from "node:net";
import { join, resolve } from "node:path";
import { scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";
import { buildNativeNetwork, type NativeNetworkArch } from "./native-network-build";

const OPENSSL = "/opt/homebrew/opt/openssl@3/bin/openssl";
const temporary = scratchFolder("ntsc-keyupdate");
const files = {
  ca: join(temporary, "ca.crt"), caKey: join(temporary, "ca.key"), key: join(temporary, "server.key"),
  cert: join(temporary, "server.crt"), csr: join(temporary, "server.csr"), ext: join(temporary, "server.ext"),
};
writeFileSync(files.ext, "subjectAltName=DNS:localhost\nbasicConstraints=critical,CA:FALSE\n" +
  "keyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n");
for (const args of [
  ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", files.caKey, "-out", files.ca, "-days", "1",
    "-subj", "/CN=Native keyupdate CA", "-addext", "basicConstraints=critical,CA:TRUE",
    "-addext", "keyUsage=critical,keyCertSign,cRLSign"],
  ["req", "-new", "-newkey", "rsa:2048", "-nodes", "-keyout", files.key, "-out", files.csr, "-subj", "/CN=localhost"],
  ["x509", "-req", "-in", files.csr, "-CA", files.ca, "-CAkey", files.caKey, "-CAcreateserial", "-out", files.cert,
    "-days", "1", "-extfile", files.ext],
]) {
  const result = spawnSync(OPENSSL, args, { encoding: "utf8", timeout: 30000 });
  if (result.status !== 0) throw new Error(result.error?.message ?? result.stderr);
}
const ca = readFileSync(files.ca, "utf8");
const cert = readFileSync(files.cert, "utf8");
const key = readFileSync(files.key, "utf8");
const output = resolve("out/network-modules/tls13-keyupdate");
mkdirSync(output, { recursive: true });

async function until(read: () => string, pattern: RegExp, timeoutMs: number, what: string): Promise<RegExpExecArray> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const found = pattern.exec(read());
    if (found !== null) return found;
    await new Promise(resolveSleep => setTimeout(resolveSleep, 25));
  }
  throw new Error("KEYUPDATE_WAIT " + what + "\n" + read());
}

function collect(child: ChildProcessWithoutNullStreams): () => string {
  let text = "";
  child.stdout.on("data", (chunk: Buffer) => { text += chunk.toString("latin1"); });
  child.stderr.on("data", (chunk: Buffer) => { text += chunk.toString("latin1"); });
  return () => text;
}

/** Resolves with the exit code even when the process has already exited. */
function exited(child: { exitCode: number | null; once: (event: "exit", listener: (code: number | null) => void) => unknown }):
  Promise<number | null> {
  return new Promise(resolveExit => {
    if (child.exitCode !== null) resolveExit(child.exitCode);
    else child.once("exit", code => resolveExit(code));
  });
}

async function freePort(): Promise<number> {
  const probe = createTcpServer();
  await new Promise<void>(resolveListen => probe.listen(0, "127.0.0.1", resolveListen));
  const address = probe.address();
  await new Promise<void>(resolveClose => probe.close(() => resolveClose()));
  if (address === null || typeof address === "string") throw new Error("KEYUPDATE_PORT");
  return address.port;
}

async function serverSide(arch: NativeNetworkArch): Promise<void> {
  const entry = resolve(output, "server-entry.ts");
  writeFileSync(entry, `import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import type { Buffer } from "native:buffer";
import { console } from "native:console";
import "native:string";
const server = tls.createServer({ cert: ${JSON.stringify(cert)}, key: ${JSON.stringify(key)} }, (conn: TLSSocket): void => {
  conn.once("data", (chunk: Buffer): void => {
    conn.end("hello " + chunk.toString().split(" ")[1]);
    server.close();
  });
});
server.listen(0, "127.0.0.1", (): void => {
  const address = server.address();
  if (typeof address === "object" && address !== null) console.log("SECURE_SERVER_PORT=" + address.port);
});
`);
  const executable = resolve(output, "server-" + arch);
  buildNativeNetwork(entry, executable, arch);
  const native = spawn("arch", ["-" + arch, executable], { stdio: ["ignore", "pipe", "pipe"] });
  const nativeOut = collect(native as unknown as ChildProcessWithoutNullStreams);
  let client: ChildProcessWithoutNullStreams | null = null;
  try {
    const port = Number((await until(nativeOut, /SECURE_SERVER_PORT=(\d+)/, 10000, "native port"))[1]);
    client = spawn(OPENSSL, ["s_client", "-connect", "127.0.0.1:" + port, "-servername", "localhost", "-tls1_3",
      "-CAfile", files.ca, "-verify_return_error", "-crlf", "-msg"]);
    const clientOut = collect(client);
    await until(clientOut, /Verify return code: 0/, 30000, "s_client handshake");
    client.stdin.write("K\n");
    await until(clientOut, />>> TLS 1\.3, Handshake \[length 0005\], KeyUpdate/, 10000, "s_client KeyUpdate sent");
    client.stdin.write("GET /ku HTTP/1.1\nHost: localhost\nConnection: close\n\n");
    await until(clientOut, /hello \/ku/, 30000, "response under the new keys");
    assert.match(clientOut(), /<<< TLS 1\.3, Handshake \[length 0005\], KeyUpdate/,
      "the native server must answer update_requested with its own KeyUpdate");
    assert.equal(await exited(native), 0, nativeOut());
    console.log("TLS13_KEYUPDATE_SERVER_PASS=" + arch);
  } finally {
    client?.kill("SIGKILL");
    native.kill("SIGKILL");
  }
}

async function clientSide(arch: NativeNetworkArch): Promise<void> {
  const port = await freePort();
  const server = spawn(OPENSSL, ["s_server", "-accept", "127.0.0.1:" + port, "-cert", files.cert, "-key", files.key,
    "-tls1_3", "-crlf", "-msg", "-naccept", "1"]);
  const serverOut = collect(server);
  let native: ChildProcessWithoutNullStreams | null = null;
  try {
    await until(serverOut, /ACCEPT/, 10000, "s_server listening");
    const entry = resolve(output, "client-entry.ts");
    writeFileSync(entry, `import tls from "native:tls";
import type { Buffer } from "native:buffer";
import { console } from "native:console";
import "native:string";
import { scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";
const conn = tls.connect({ port: ${port}, host: "127.0.0.1", servername: "localhost", ca: ${JSON.stringify(ca)} }, (): void => {
  conn.write("GET /ku HTTP/1.1\\r\\nHost: localhost\\r\\n\\r\\n");
});
conn.once("data", (chunk: Buffer): void => {
  console.log(chunk.toString().startsWith("HTTP/1.1 200 OK") ? "TLS13_KEYUPDATE_CLIENT_PASS" : "TLS13_KEYUPDATE_CLIENT_BAD");
  conn.end();
});
`);
    const executable = resolve(output, "client-" + arch);
    buildNativeNetwork(entry, executable, arch);
    native = spawn("arch", ["-" + arch, executable]);
    const nativeOut = collect(native);
    await until(serverOut, /GET \/ku HTTP\/1\.1/, 30000, "native request");
    server.stdin.write("K\n");
    await until(serverOut, />>> TLS 1\.3, Handshake \[length 0005\], KeyUpdate/, 10000, "s_server KeyUpdate sent");
    server.stdin.write("HTTP/1.1 200 OK\nContent-Length: 4\nConnection: close\n\nok\n");
    await until(nativeOut, /TLS13_KEYUPDATE_CLIENT_PASS/, 30000, "native reply");
    await until(serverOut, /<<< TLS 1\.3, Handshake \[length 0005\], KeyUpdate/, 10000,
      "the native client must answer update_requested with its own KeyUpdate");
    assert.equal(await exited(native), 0, nativeOut());
    console.log("TLS13_KEYUPDATE_CLIENT_PASS=" + arch);
  } finally {
    native?.kill("SIGKILL");
    server.kill("SIGKILL");
  }
}

try {
  for (const arch of ["arm64", "x86_64"] as NativeNetworkArch[]) {
    await serverSide(arch);
    await clientSide(arch);
  }
  console.log("TLS13_KEYUPDATE_PASS");
} finally { rmSync(temporary, { recursive: true, force: true }); }
