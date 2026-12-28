/**
 * The program's own client (runtime/own-*.ts) is the one of Linux, which this suite cannot run. What it does is the same on any system that
 * has sockets, so here a copy of the compiler gives it to macOS too: the fixtures of the network, and own_*.ts, which are only for this client, run
 * with it and are compared with Node. What only Linux can tell is in documentation/reference/WEB_NETWORK.md.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { constants, copyFileSync, cpSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { removeScratch, scratchFolder } from "../../pipeline/cache-root.ts";
import { rootCert } from "../../../../../fixtures/checks/native-tls/tls_attack_keys.ts";

const compiler = resolve(import.meta.dir, "../../..");
const root = resolve(compiler, "../..");
const fixture = (name: string): string => join(root, "fixtures/checks/native-web", `${name}.ts`);
const mac = process.platform === "darwin";
const arch = process.arch === "arm64" ? "arm64" : "x86_64";
let scratch = "";

beforeAll(() => {
  if (!mac) return;
  scratch = scratchFolder("web-own");
  mkdirSync(join(scratch, "packages"));
  symlinkSync(join(root, "node_modules"), join(scratch, "node_modules"));
  for (const name of readdirSync(join(root, "packages"))) {
    if (name !== basename(compiler)) symlinkSync(join(root, "packages", name), join(scratch, "packages", name));
  }
  cpSync(compiler, join(scratch, "packages", basename(compiler)), { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE });
  const features = join(scratch, "packages", basename(compiler), "src/features");
  // The third is where the system's authorities are read from: PEM files, not the Keychain.
  for (const name of ["web/runtime/transport", "web/runtime/wire", "tls/runtime/system-certificates.platform"]) {
    copyFileSync(join(features, `${name}.linux.ts`), join(features, `${name}.macos.ts`));
  }
  writeFileSync(join(scratch, "root.pem"), rootCert);
});
afterAll(() => { if (scratch.length > 0) removeScratch(scratch); });

/** `trusted`: the variable that names the file of the authority, SSL_CERT_FILE for the program's system and Node's own. */
function run(command: string, args: string[], trusted: "SSL_CERT_FILE" | "NODE_EXTRA_CA_CERTS" = "NODE_EXTRA_CA_CERTS", timeout = 900_000): string[] {
  const { NODE_USE_SYSTEM_CA: _, NODE_EXTRA_CA_CERTS: __, ...env } = process.env;
  const result = spawnSync(command, args, { cwd: root, encoding: "utf8", timeout, env: { ...env, [trusted]: join(scratch, "root.pem") } });
  expect(result.status, `${command} ${args.join(" ")}\n${result.stdout}${result.stderr}`).toBe(0);
  return result.stdout.trimEnd().split("\n");
}

/** What the program prints in Node. */
function inNode(entry: string): string[] {
  // What scripts/dev/fixture-check.ts reads too: the options Node needs to have the same API.
  const flags = /^\/\/ Flags:(.*)$/m.exec(readFileSync(entry, "utf8"))?.[1]?.trim().split(/\s+/) ?? [];
  return run("node", [...flags, "--import", join(root, "scripts/node-compat/register-native.mjs"), "--experimental-transform-types", "--no-warnings", entry]);
}
/** What it prints compiled with the client of Linux. */
function withOwn(entry: string): string[] {
  const program = join(scratch, basename(entry, ".ts"));
  run("bun", [join(scratch, "packages", basename(compiler), "src/cli.ts"), "compile", entry, "-o", program, `--arch=${arch}`, "-O2"]);
  // The client of the system is not in it.
  expect(readFileSync(program).includes("NSURLSession")).toBe(false);
  // One that does not end is a defect: it is not waited for.
  return run(program, [], "SSL_CERT_FILE", 180_000);
}
function both(entry: string): { node: string[]; own: string[] } {
  return { node: inNode(entry), own: withOwn(entry) };
}

for (const name of ["web_fetch", "web_socket", "web_event_source"]) {
  test.if(mac)(`${name}: the same as Node`, () => {
    const { node, own } = both(fixture(name));
    expect(own).toEqual(node);
  }, 1_800_000);
}

test.if(mac)("web_cookies: what the matrix has, because Node keeps no cookies", () => {
  const matrix = JSON.parse(readFileSync(join(root, "feature-matrix.json"), "utf8")) as { features: { id: string; assertions: { stdoutOrdered?: string[] } }[] };
  const expected = matrix.features.find((feature) => feature.id === "native_web_cookies")?.assertions.stdoutOrdered ?? [];
  expect(expected.length).toBeGreaterThan(0);
  const own = withOwn(fixture("web_cookies"));
  // In order, with others in between.
  let at = 0;
  for (const line of expected) {
    const found = own.findIndex((printed, index) => index >= at && printed.includes(line));
    expect(found, line).toBeGreaterThanOrEqual(0);
    at = found + 1;
  }
}, 1_800_000);

test.if(mac)("servers of every kind: the same as Node, but for what is named here", () => {
  const { node, own } = both(fixture("own_client"));
  // Node takes a space before the colon, which RFC 9112 (5.1) calls a way to make two servers disagree, and leaves the spaces after a
  // value, which RFC 9110 (5.5) and the Fetch standard take off.
  expect(own).toContain("/space-colon TypeError");
  expect(own).toContain('/spaces 200 2 "ok" x-spaces="a  b" x-empty=""');
  const pool = (lines: string[]): number => lines.findLastIndex((line) => line.startsWith("/head ")) + 1;
  const answers = (lines: string[]): string[] => lines.slice(0, pool(lines)).filter((line) => !/^.space(s|-colon) /.test(line));
  expect(answers(own)).toEqual(answers(node));
  // Node keeps several connections and turns between them; this one takes the last that was used.
  expect(own.slice(pool(own))).toEqual([
    '/closing 200 2 "ok"',
    ...[1, 2, 3, 4, 5].map((count) => `/count 200 27 "request ${count} of its connection"`),
    "connections: 1",
    '/closing 200 2 "ok"',
    "together: 4",
    '/closing 200 2 "ok"',
    '/stale 200 5 "hello"',
    '/stale 200 5 "hello"',
    // Twice in a connection the server ended, and twice more in a new one.
    "asked: 4",
    "done",
  ]);
}, 1_800_000);

test.if(mac)("alone in the program, with the servers in another process: the same as Node", async () => {
  // The loop of a program without a server of its own only has these connections to look at.
  const servers = spawn("bun", [join(root, "fixtures/checks/native-web/own_alone_servers.ts")], { stdio: ["ignore", "pipe", "inherit"] });
  try {
    const [addresses] = await once(servers.stdout, "data") as [Buffer];
    process.env["OWN_ALONE"] = addresses.toString().trim();
    const { node, own } = both(fixture("own_alone"));
    expect(own).toEqual(node);
    expect(own).toContain("after a rest: 200 heard POST");
  } finally {
    delete process.env["OWN_ALONE"];
    servers.kill();
  }
}, 1_800_000);

test.if(mac)("https and wss: who is taken and who is refused, the same as Node", () => {
  const { node, own } = both(fixture("own_secure"));
  // Node takes up the session again in the second connection, and of a TLS 1.2 one its server no longer knows the name; this client always
  // makes a new one (KNOWN_ISSUES, "sem retomada de sessão"), which says it.
  const named = node.map((line) => line.startsWith("honest, TLS 1.2: ") ? line.replace("localhost/http/1.1 false/http/1.1", "localhost/http/1.1 localhost/http/1.1") : line);
  expect(own).toEqual(named);
}, 1_800_000);
