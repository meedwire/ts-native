#!/usr/bin/env bun
/**
 * Ports official Node tests (`.cache/node-compat/node/test/parallel/*.js`) to
 * TypeScript for ts-native: the module requires become `native:*` imports (the
 * Node oracle maps them back), the built-ins ts-native imports explicitly are
 * imported, and the result is written to `tests/node/parallel/<name>.ts`.
 * The logic is untouched; the type annotations TypeScript needs come from the
 * heuristics below and from type-ports.ts (a port is valid only when it still
 * passes in Node).
 *
 *   bun run scripts/node-compat/port.ts --module=http [--force] [test-http-foo ...]
 *
 * Every written port then goes through type-ports.ts (annotations inferred by
 * TypeScript from the code itself).
 */
import ts from "typescript";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const UPSTREAM = join(ROOT, ".cache/node-compat/node/test/parallel");
const PORTED = join(ROOT, "tests/node/parallel");
const NODE_VERSION = "v22.22.2";
/** Header line of a test that needs Node internals: no port can pass it without them (the régua counts these). */
const OUT_OF_REACH = "// Out of reach:";

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const force = args.includes("--force");
const named = args.filter((arg) => !arg.startsWith("--"));
const module = flag("module");
// An unknown flag (`--dry` does not exist here) must not fall through to a --force rewrite.
const unknown = args.filter((arg) => arg.startsWith("--") && arg !== "--force" && !arg.startsWith("--module="));
if (unknown.length > 0) {
  console.error(`port: unknown flag(s) ${unknown.join(" ")} (only --force and --module=)`);
  process.exit(2);
}

/** Node module → native module the port imports (the oracle maps it back). */
const NATIVE_MODULES: Record<string, string> = {
  http: "native:http",
  https: "native:https",
  http2: "native:http2",
  net: "native:net",
  tls: "native:tls",
  dns: "native:dns",
  events: "native:events",
  stream: "native:stream",
  assert: "native:assert",
  url: "native:url",
  util: "native:util",
  buffer: "native:buffer",
  timers: "native:timers",
  crypto: "native:crypto",
  fs: "native:fs",
  path: "native:path",
  os: "native:os",
  child_process: "native:child_process",
  querystring: "native:querystring",
  perf_hooks: "native:perf_hooks",
  cluster: "native:cluster",
  domain: "native:domain",
  async_hooks: "native:async_hooks",
  dgram: "native:dgram",
  worker_threads: "native:worker_threads",
  tty: "native:tty",
  test: "native:test",
  "dns/promises": "native:dns/promises",
  "timers/promises": "native:timers/promises",
  "stream/promises": "native:stream/promises",
  v8: "native:v8",
};

/**
 * Node's internal modules whose exports the test uses are the public http API
 * (`require('_http_agent').Agent === require('http').Agent`), so the port
 * imports native:http and the result in Node is the same.
 */
const PUBLIC_INTERNAL_MODULES: Record<string, string> = {
  _http_agent: "native:http",
  _http_client: "native:http",
  _http_server: "native:http",
  _http_outgoing: "native:http",
  _http_incoming: "native:http",
};

/**
 * What the `_http_*` modules export that is also on `require('http')` (the same
 * object in Node). Anything else they export (`kConnectionsCheckingInterval`,
 * `kHighWaterMark`, ...) is a Node internal with no public counterpart.
 */
const PUBLIC_HTTP_NAMES = new Set([
  "Agent", "globalAgent", "ClientRequest", "IncomingMessage", "OutgoingMessage",
  "validateHeaderName", "validateHeaderValue", "STATUS_CODES", "Server", "ServerResponse",
]);

/** A Node internal module (`internal/*`, `_http_common`): the test is out of reach of a public API. */
function isNodeInternal(spec: string): boolean {
  const name = spec.startsWith("node:") ? spec.slice(5) : spec;
  return name.startsWith("internal/") || (name.startsWith("_") && !(name in PUBLIC_INTERNAL_MODULES));
}

function nativeSpecifier(spec: string): string | null {
  const name = spec.startsWith("node:") ? spec.slice(5) : spec;
  if (name === "../common" || name === "../common/index") return "../common/index.ts";
  if (name.startsWith("../common/")) return `${name}.ts`;
  // A sibling test the test runs in-process (`require('./test-tls-ticket.js')`): its port.
  if (/^\.\/test-[\w.-]+\.js$/.test(name)) return name.replace(/\.js$/, ".ts");
  return NATIVE_MODULES[name] ?? PUBLIC_INTERNAL_MODULES[name] ?? null;
}

/** test/common modules whose `module.exports` is one function or class: the port default-exports it. */
const COMMON_DEFAULT_EXPORTS = new Set(["countdown", "tick", "websocket-server", "arraystream"]);

/** A test/common module the port imports as a namespace (`import * as common`), not a default. */
function isCommonNamespace(spec: string): boolean {
  const common = /(?:^|\/)common(?:\/([\w-]+))?(?:\.js)?$/.exec(spec);
  if (!spec.includes("common") || common === null) return false;
  return !COMMON_DEFAULT_EXPORTS.has(common[1] ?? "index");
}

/** The module-scope default import that stands for `require(spec)` inside an expression or a block. */
function hoistedModule(spec: string, target: string, hoisted: Map<string, string>): string {
  const local = `__node_${spec.replace(/^node:/, "").replace(/[^A-Za-z0-9_$]/g, "_")}`;
  hoisted.set(local, isCommonNamespace(spec)
    ? `import * as ${local} from "${target}";`
    : `import ${local} from "${target}";`);
  return local;
}

/**
 * `const x = require('m');`, `const { a, b: c } = require('m');`, `require('m');`
 * at the top level become imports. Any other `require('m')` (a member of it,
 * a call on it, or one inside a block, where an import cannot go) reads a
 * default import hoisted to the module scope (`hoisted`).
 */
function convertRequires(source: string, unsupported: string[], hoisted: Map<string, string>): string {
  let out = source.replace(/^\s*['"]use strict['"];?\s*\n/m, "");
  const declaration = (indent: string, statement: string, spec: string, local: () => string): string => {
    if (indent.length === 0) return statement;
    const target = nativeSpecifier(spec)!;
    return `${indent}${local().replace("%M", hoistedModule(spec, target, hoisted))}`;
  };
  out = out.replace(/^([ \t]*)(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*require\((['"])([^'"]+)\3\)\s*;?(?=\s*$)/gm,
    (whole, indent: string, local: string, _q: string, spec: string) => {
      const target = nativeSpecifier(spec);
      if (target === null) {
        unsupported.push(spec);
        return whole;
      }
      if (isCommonNamespace(spec)) {
        return declaration(indent, `import * as ${local} from "${target}";`, spec, () => `const ${local} = %M;`);
      }
      return declaration(indent, `import ${local} from "${target}";`, spec, () => `const ${local} = %M;`);
    });
  // Only a whole statement: `const { X } = require('crypto').constants;` reads a member (the pass below).
  out = out.replace(/^([ \t]*)(?:const|let|var)\s+\{([^}]+)\}\s*=\s*require\((['"])([^'"]+)\3\)\s*;?(?=[ \t]*$)/gm,
    (whole, indent: string, names: string, _q: string, spec: string) => {
      const target = nativeSpecifier(spec);
      if (target === null) {
        unsupported.push(spec);
        return whole;
      }
      const bindings = names.split(",").map((entry) => entry.trim()).filter((entry) => entry.length > 0)
        .map((entry) => entry.replace(/\s*:\s*/, " as "));
      if (spec.replace(/^node:/, "") in PUBLIC_INTERNAL_MODULES) {
        const internal = bindings.map((entry) => entry.split(" as ")[0]!).filter((name) => !PUBLIC_HTTP_NAMES.has(name));
        if (internal.length > 0) {
          unsupported.push(`${spec} (${internal.join(", ")})`);
          return whole;
        }
      }
      return declaration(indent, `${indent}import { ${bindings.join(", ")} } from "${target}";`, spec, () => `const {${names}} = %M;`);
    });
  out = out.replace(/^([ \t]*)require\((['"])([^'"]+)\2\)\s*;?(?=\s*$)/gm, (whole, indent: string, _q: string, spec: string) => {
    const target = nativeSpecifier(spec);
    if (target === null) {
      unsupported.push(spec);
      return whole;
    }
    if (indent.length > 0) {
      hoisted.set(`import "${target}"`, `import "${target}";`);
      return "";
    }
    return `${indent}import "${target}";`;
  });
  // What is left is a `require('m')` inside an expression: `require('http').Agent`.
  out = out.replace(/\brequire\((['"])([^'"]+)\1\)/g, (whole, _q: string, spec: string, offset: number, text: string) => {
    const target = nativeSpecifier(spec);
    // `require('_http_server').kConnectionsCheckingInterval`: not on the public http module.
    // Without a member it is the destructuring the pass above left out for the same reason.
    const member = /^\.([A-Za-z_$][\w$]*)/.exec(text.slice(offset + whole.length))?.[1];
    if (spec.replace(/^node:/, "") in PUBLIC_INTERNAL_MODULES && (member === undefined || !PUBLIC_HTTP_NAMES.has(member))) {
      if (member !== undefined) unsupported.push(`${spec} (${member})`);
      return whole;
    }
    if (target === null) {
      unsupported.push(spec);
      return whole;
    }
    return hoistedModule(spec, target, hoisted);
  });
  return out;
}

/**
 * CommonJS globals of the module itself. The test is always the main module, so
 * `__filename` is `process.argv[1]` (the same absolute path in Node) and
 * `__dirname` its directory.
 */
function moduleGlobals(source: string, hoisted: Map<string, string>): string {
  let out = source.replace(/\b__filename\b/g, "process.argv[1]");
  if (/\b__dirname\b/.test(out)) {
    const path = hoistedModule("path", nativeSpecifier("path")!, hoisted);
    out = out.replace(/\b__dirname\b/g, `${path}.dirname(process.argv[1])`);
    // A sibling test run by path (`path.resolve(__dirname, 'test-http2-ping.js')`): its port.
    out = out.replace(/(dirname\(process\.argv\[1\]\),\s*)(['"])(test-[\w.-]+)\.js\2/g, "$1$2$3.ts$2");
  }
  return out;
}

/**
 * A `return` at the top level ends a CommonJS module, whose body Node runs as a
 * function; an ES module cannot return. The body goes into a function called
 * once (the same scope rules: the CommonJS body is a function too), with the
 * imports, which ES hoists anyway, left at the top.
 */
function wrapTopLevelReturn(source: string): string {
  const file = ts.createSourceFile("port.ts", source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS);
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found || ts.isFunctionLike(node) || ts.isClassLike(node)) return;
    if (ts.isReturnStatement(node)) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(file, visit);
  if (!found || file.statements.length === 0) return source;
  const imports = file.statements.filter((statement) => ts.isImportDeclaration(statement));
  const head = source.slice(0, file.statements[0]!.getStart(file));
  let body = "";
  let cursor = file.statements[0]!.getStart(file);
  for (const statement of imports) {
    body += source.slice(cursor, statement.getFullStart());
    cursor = statement.getEnd();
  }
  body += source.slice(cursor);
  return [
    head.trimEnd(),
    ...imports.map((statement) => statement.getText(file)),
    "// The CommonJS module body: it returns early at the top level.",
    "function moduleBody() {",
    body.replace(/^\n+/, "").trimEnd(),
    "}",
    "moduleBody();",
    "",
  ].filter((line, index) => index > 0 || line.length > 0).join("\n");
}

/**
 * Helpers of Node's test/common that cannot live in common/index.ts (compiled
 * into every port) because TS Native Strong rejects what they need: the port
 * imports them from their own module (the same function).
 */
const COMMON_OWN_MODULES: Record<string, string> = {
  mustNotMutateObjectDeep: "../common/must-not-mutate.ts",
  getArrayBufferViews: "../common/buffer-views.ts",
  getBufferSources: "../common/buffer-views.ts",
};

/** Node fixture modules a test loads with `require(fixtures.path('<name>'))`: their typed ports. */
const FIXTURE_MODULES: Record<string, string> = {
  "tls-connect": "../common/fixtures-tls-connect.ts",
};

function commonOwnModules(source: string, hoisted: Map<string, string>): string {
  // A dynamic import of a common module (`await import('../common/tls.js')`): its port.
  source = source.replace(/\bimport\((['"])\.\.\/common\/([\w-]+)\.js\1\)/g, 'import("../common/$2.ts")');
  // A dynamic import of a Node module (`await import('node:https')`): its native module.
  source = source.replace(/\bimport\((['"])(?:node:)?([\w/]+)\1\)/g, (whole, _q: string, name: string) => {
    const target = nativeSpecifier(name);
    return target === null || target.startsWith(".") ? whole : `import("${target}")`;
  });
  let out = source.replace(/\brequire\(\s*fixtures\.path\((['"])([\w.-]+)\1\)\s*\)/g, (whole, _q: string, name: string) => {
    const target = FIXTURE_MODULES[name];
    if (target === undefined) return whole;
    const local = `__fixture_${name.replace(/[^A-Za-z0-9_$]/g, "_")}`;
    hoisted.set(local, `import * as ${local} from "${target}";`);
    return local;
  });
  // `const { assert, connect } = require(fixtures.path('tls-connect'))` at the top level: named
  // imports (an assertion function must be a declared name: TS2775 on a destructured one).
  out = out.replace(/^const \{([^}]*)\} = (__fixture_\w+);\n/gm, (whole, names: string, local: string) => {
    const target = /from "([^"]+)"/.exec(hoisted.get(local) ?? "")?.[1];
    if (target === undefined) return whole;
    const list = names.split(",").map((entry) => entry.trim()).filter((entry) => entry.length > 0).join(", ");
    hoisted.set(`${local} names`, `import { ${list} } from "${target}";`);
    return "";
  });
  for (const local of [...hoisted.keys()].filter((key) => key.startsWith("__fixture_") && !key.includes(" "))) {
    if (!new RegExp(`\\b${local}\\b`).test(out)) hoisted.delete(local);
  }
  for (const [name, target] of Object.entries(COMMON_OWN_MODULES)) {
    const pattern = new RegExp(`\\bcommon\\.${name}\\b`, "g");
    if (!pattern.test(out)) continue;
    out = out.replace(pattern, name);
    hoisted.set(`import { ${name} }`, `import { ${name} } from "${target}";`);
  }
  return out;
}

/** Built-ins that are globals in Node and explicit imports in ts-native. */
function implicitImports(source: string): string[] {
  const lines: string[] = [];
  const uses = (pattern: RegExp): boolean => pattern.test(source);
  if (uses(/\bconsole\./)) lines.push(`import { console } from "native:console";`);
  if (uses(/\bprocess\b/) && !uses(/import\s+process\b/)) lines.push(`import process from "native:process";`);
  const timers = ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "clearImmediate"].filter((name) => uses(new RegExp(`\\b${name}\\(`)));
  if (timers.length > 0) lines.push(`import { ${timers.join(", ")} } from "native:timers";`);
  if (uses(/\bJSON\./)) lines.push(`import { JSON } from "native:json";`);
  if (uses(/\bBuffer\b/) && !uses(/import\s.*Buffer/)) lines.push(`import { Buffer } from "native:buffer";`);
  if (uses(/\bnew Map\b/) && !uses(/import\s.*\bMap\b/)) lines.push(`import { Map } from "native:map";`);
  if (uses(/\bnew Set\b/) && !uses(/import\s.*\bSet\b/)) lines.push(`import { Set } from "native:set";`);
  if (uses(/\b(new Date\b|Date\.)/) && !uses(/import\s.*\bDate\b/)) lines.push(`import { Date } from "native:date";`);
  const urlGlobals = ["URL", "URLSearchParams"].filter((name) => uses(new RegExp(`\\b${name}\\b`)) && !uses(new RegExp(`import\\s.*\\b${name}\\b`)));
  if (urlGlobals.length > 0) lines.push(`import { ${urlGlobals.join(", ")} } from "native:url";`);
  lines.push(`import "native:string";`);
  return lines;
}

/**
 * `http.Server(...)`, `net.Socket(...)` without `new` (a legacy call form TypeScript rejects;
 * Node's constructors return `new` themselves) is the same construction.
 */
function constructCalls(source: string): string {
  return source.replace(/(^|[^.\w])(?<!new )((?:https?\.(?:Server|Agent))|(?:net\.(?:Server|Socket|Stream))|(?:tls\.Server))\(/g, "$1new $2(");
}

/**
 * The type annotations TypeScript needs and that follow from the code itself
 * (no behavior changes): `server.address().port` is an AddressInfo once the
 * server listens; `(req, res)` of a request listener; `res` of a response
 * callback; `socket`.
 */
function typeHints(source: string): { source: string; httpTypes: Set<string>; netTypes: Set<string> } {
  const httpTypes = new Set<string>();
  const netTypes = new Set<string>();
  let out = source.replace(/((?:this|[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*))\.address\(\)\.(port|address|family)\b/g, (_m, target: string, field: string) => {
    netTypes.add("AddressInfo");
    return `(${target}.address() as AddressInfo).${field}`;
  });
  // `const { port } = server.address();`
  out = out.replace(/^(\s*(?:const|let) \{[^}]*\} = )([A-Za-z_$][\w$]*)\.address\(\);/gm, (_m, lead: string, target: string) => {
    netTypes.add("AddressInfo");
    return `${lead}${target}.address() as AddressInfo;`;
  });
  // (req, res) of a request listener.
  out = out.replace(/(function\s*\w*\s*\(|\()\s*req\s*,\s*res\s*\)(\s*(?:=>|\{))/g, (_m, open: string, close: string) => {
    httpTypes.add("IncomingMessage");
    httpTypes.add("ServerResponse");
    return `${open}req: IncomingMessage, res: ServerResponse)${close}`;
  });
  // (res) / res => of a response callback.
  out = out.replace(/(function\s*\w*\s*\(|\()\s*(res|response)\s*\)(\s*(?:=>|\{))/g, (_m, open: string, name: string, close: string) => {
    httpTypes.add("IncomingMessage");
    return `${open}${name}: IncomingMessage)${close}`;
  });
  out = out.replace(/(\(|,\s*)(res|response)\s*=>/g, (_m, lead: string, name: string) => {
    httpTypes.add("IncomingMessage");
    return `${lead}(${name}: IncomingMessage) =>`;
  });
  // (socket) of a connection listener.
  out = out.replace(/(function\s*\w*\s*\(|\()\s*(socket|conn|connection)\s*\)(\s*(?:=>|\{))/g, (_m, open: string, name: string, close: string) => {
    netTypes.add("Socket");
    return `${open}${name}: Socket)${close}`;
  });
  // `this` of a listen callback: type-ports.ts takes it from the listener's
  // contextual type (the http or the net server, whichever listens).
  return { source: out, httpTypes, netTypes };
}

function typeImports(httpTypes: Set<string>, netTypes: Set<string>): string[] {
  const lines: string[] = [];
  if (httpTypes.size > 0) lines.push(`import type { ${[...httpTypes].sort().join(", ")} } from "native:http";`);
  if (netTypes.size > 0) lines.push(`import type { ${[...netTypes].sort().join(", ")} } from "native:net";`);
  return lines;
}

/** An ES module test (`.mjs`): its imports name Node modules and `../common/*.mjs`. */
function convertImports(source: string, unsupported: string[]): string {
  return source.replace(/(\bfrom\s+|^\s*import\s+)(['"])([^'"]+)\2/gm, (whole, lead: string, _q: string, spec: string) => {
    const common = /^\.\.\/common\/(.+)\.mjs$/.exec(spec);
    if (common) return `${lead}"../common/${common[1]}.ts"`;
    const target = nativeSpecifier(spec);
    if (target === null) {
      unsupported.push(spec);
      return whole;
    }
    return `${lead}"${target}"`;
  });
}

function port(name: string): string {
  const esm = !existsSync(join(UPSTREAM, `${name}.js`)) && existsSync(join(UPSTREAM, `${name}.mjs`));
  const upstream = join(UPSTREAM, esm ? `${name}.mjs` : `${name}.js`);
  const raw = readFileSync(upstream, "utf8");
  const unsupportedImports: string[] = [];
  const source = esm ? convertImports(raw, unsupportedImports) : raw;
  const unsupported: string[] = [...unsupportedImports];
  const hoisted = new Map<string, string>();
  const hinted = typeHints(constructCalls(wrapTopLevelReturn(commonOwnModules(moduleGlobals(convertRequires(source, unsupported, hoisted), hoisted), hoisted))));
  const converted = hinted.source;
  const header = [
    `// Port of test/parallel/${name}.${esm ? "mjs" : "js"} (Node ${NODE_VERSION}): requires are native:* imports and`,
    `// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.`,
  ];
  // Internals reached through a common helper or the V8 natives syntax, not through a require.
  if (/\bhasMultiLocalhost\b/.test(source)) unsupported.push("common/net hasMultiLocalhost (internalBinding('tcp_wrap'))");
  if (/^\/\/ Flags:.*--allow[-_]natives[-_]syntax/m.test(source)) unsupported.push("V8 natives syntax (%-functions, --allow-natives-syntax)");
  if (/\bprocess\.binding\(/.test(source)) unsupported.push("process.binding (internal bindings)");
  const internals = [...new Set(unsupported)].filter((spec) => isNodeInternal(spec) || spec.includes(" ("));
  const missing = [...new Set(unsupported)].filter((spec) => !internals.includes(spec));
  if (internals.length > 0) header.push(`${OUT_OF_REACH} Node internals with no public API: ${internals.join(", ")}.`);
  if (missing.length > 0) header.push(`// Modules without a ts-native counterpart yet: ${missing.join(", ")}.`);
  // Imports go after the header, before the converted body (whose own imports keep their order).
  const body = converted.split("\n");
  const firstCode = body.findIndex((line) => line.trim().length > 0 && !line.trim().startsWith("//"));
  const leading = firstCode < 0 ? body : body.slice(0, firstCode);
  const rest = firstCode < 0 ? [] : body.slice(firstCode);
  return [
    ...header,
    ...leading.filter((line) => line.trim().length > 0),
    ...implicitImports(converted),
    ...hoisted.values(),
    ...typeImports(hinted.httpTypes, hinted.netTypes),
    ...rest,
  ].join("\n");
}

const candidates = named.length > 0
  ? named
  : readdirSync(UPSTREAM).filter((file) => /\.m?js$/.test(file) && (module === undefined || file.startsWith(`test-${module}-`)))
    .map((file) => file.replace(/\.m?js$/, "")).sort();
let kept = 0;
const writtenNames: string[] = [];
for (const name of candidates) {
  const target = join(PORTED, `${name}.ts`);
  if (existsSync(target) && !force) {
    kept += 1;
    continue;
  }
  writeFileSync(target, port(name));
  writtenNames.push(name);
}
console.log(`port: ${writtenNames.length} written, ${kept} kept (already ported; --force overwrites)`);
// The annotations TypeScript infers from the code (type-ports.ts): only types, the logic stays.
if (writtenNames.length > 0) {
  const typed = Bun.spawnSync(["bun", join(import.meta.dir, "type-ports.ts"), ...writtenNames], { stdout: "inherit", stderr: "inherit" });
  if (typed.exitCode !== 0) process.exit(typed.exitCode ?? 1);
}
