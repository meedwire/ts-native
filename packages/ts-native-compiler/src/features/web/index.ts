/**
 * The network API of the browser as globals: fetch, Headers, Request, Response,
 * Blob, File, FormData, ReadableStream, WebSocket, EventSource (and
 * URL/URLSearchParams, whose classes are native:url's).
 *
 * Each one is a piece of its own: it is woven when a program names its global,
 * or, for what a Request or a Response makes (`json`, `blob`, `formData`,
 * `body`), when a program that uses the network has that name anywhere. A piece
 * left out leaves an empty function in its place (HOOKS). A program that names
 * nothing of this has not one byte of it.
 */
import ts from "typescript";
import { resolve } from "path";
import type { TopLevelStmt } from "../../ir/nodes.ts";
import type { NativeWebRuntimeCapabilities } from "../../runtime/capability-types.ts";
import { lowerSelfHostedRuntimeSystemCalls } from "../ffi/self-hosted-runtime.ts";
import type { FeatureModule } from "../contracts.ts";
import { networkPermissions } from "../network.ts";

interface WebBindings {
  /** The globals the program names as values. */
  globals: Set<string>;
  /** The files of runtime/ those need. */
  pieces: Set<string>;
  /** Request.signal makes a signal of its own. */
  needsSignal: boolean;
}

interface WebGlobal {
  /** What the free identifier becomes. */
  name: string;
  /** The file of runtime/ that has it; null: native:url's. */
  piece: string | null;
}

export const WEB_GLOBALS: Record<string, WebGlobal> = {
  fetch: { name: "__ntsc_web_fetch", piece: "fetch.ts" },
  Headers: { name: "__ntsc_web_Headers", piece: "headers.ts" },
  Request: { name: "__ntsc_web_Request", piece: "request.ts" },
  Response: { name: "__ntsc_web_Response", piece: "response.ts" },
  Blob: { name: "__ntsc_web_Blob", piece: "blob.ts" },
  File: { name: "__ntsc_web_File", piece: "blob.ts" },
  FormData: { name: "__ntsc_web_FormData", piece: "form-data.ts" },
  ReadableStream: { name: "__ntsc_web_ReadableStream", piece: "stream.ts" },
  ReadableStreamDefaultReader: { name: "__ntsc_web_ReadableStreamDefaultReader", piece: "stream.ts" },
  WebSocket: { name: "__ntsc_web_WebSocket", piece: "websocket.ts" },
  EventSource: { name: "__ntsc_web_EventSource", piece: "event-source.ts" },
  cookieStore: { name: "__ntsc_web_cookie_store", piece: "cookies.ts" },
  MessageEvent: { name: "__ntsc_web_MessageEvent", piece: "message-event.ts" },
  CloseEvent: { name: "__ntsc_web_CloseEvent", piece: "message-event.ts" },
  URL: { name: "__ntsc_url_URL", piece: null },
  URLSearchParams: { name: "__ntsc_url_URLSearchParams", piece: null },
};

/** The pieces a member name brings when the program has a body to call it on. */
const MEMBER_PIECES: Record<string, string> = {
  json: "json.ts",
  blob: "blob.ts",
  formData: "form-data.ts",
  body: "stream.ts",
  stream: "stream.ts",
};

/** The globals whose objects have a body. */
const WITH_BODY = ["fetch", "Request", "Response", "Blob", "File", "FormData"];

const NETWORK = ["fetch", "WebSocket", "EventSource"];

/** An empty function of a piece, and the function of another piece that takes its place when it is woven. */
const HOOKS: Array<[hook: string, target: string]> = [
  ["__ntsc_web_hook_json_parse", "__ntsc_web_json_parse"],
  ["__ntsc_web_hook_json_stringify", "__ntsc_web_json_stringify"],
  ["__ntsc_web_hook_blob_extract", "__ntsc_web_blob_extract"],
  ["__ntsc_web_hook_blob_make", "__ntsc_web_blob_make"],
  ["__ntsc_web_hook_form_extract", "__ntsc_web_form_extract"],
  ["__ntsc_web_hook_form_parse", "__ntsc_web_form_parse"],
  ["__ntsc_web_hook_stream_extract", "__ntsc_web_stream_extract"],
  ["__ntsc_web_hook_stream_show", "__ntsc_web_stream_show"],
  ["__ntsc_web_hook_stream_locked", "__ntsc_web_stream_locked"],
  ["__ntsc_web_hook_stream_used", "__ntsc_web_stream_used"],
  ["__ntsc_web_hook_blob_stream", "__ntsc_web_stream_show"],
  ["__ntsc_web_hook_cookies_for", "__ntsc_web_cookies_for"],
  ["__ntsc_web_hook_cookies_keep", "__ntsc_web_cookies_keep"],
];

/** The options that ask for the jar of cookies.ts. */
const WITH_COOKIES = ["credentials", "withCredentials"];

/** An identifier naming one of those globals (declared by ts-native-types, not a binding of the program). */
export function isWebGlobal(identifier: ts.Identifier, checker: ts.TypeChecker | undefined): boolean {
  if (!Object.prototype.hasOwnProperty.call(WEB_GLOBALS, identifier.text)) return false;
  const declaration = checker?.getSymbolAtLocation(identifier)?.declarations?.[0];
  return declaration !== undefined && isWebDeclaration(declaration);
}

function isWebDeclaration(declaration: ts.Declaration): boolean {
  const source = declaration.getSourceFile();
  // The declaration is a global of ts-native-types: not the standard library's, nor a class of `declare module "native:url"`.
  const statement = ts.isVariableDeclaration(declaration) ? declaration.parent.parent : declaration;
  return source.isDeclarationFile && !source.hasNoDefaultLib && statement.parent === source;
}

const ITERABLES = new Set(["Headers", "FormData", "URLSearchParams"]);

/** A value of a global that is iterated by its entries (`for (const [name, value] of headers)`). */
export function isWebIterable(expression: ts.Expression, checker: ts.TypeChecker | undefined): boolean {
  const name = webClassOf(expression, checker);
  return name !== null && ITERABLES.has(name);
}

/** What `for await` walks: the chunks of a ReadableStream. */
export function isWebAsyncIterable(expression: ts.Expression, checker: ts.TypeChecker | undefined): boolean {
  return webClassOf(expression, checker) === "ReadableStream";
}

/** The class of ts-native-types a value is an object of. */
function webClassOf(expression: ts.Expression, checker: ts.TypeChecker | undefined): string | null {
  const symbol = checker?.getTypeAtLocation(expression).getSymbol();
  const declaration = symbol?.declarations?.[0];
  return symbol !== undefined && declaration !== undefined && isWebDeclaration(declaration) ? symbol.name : null;
}

function collectSource(source: ts.SourceFile, checker: ts.TypeChecker, globals: Set<string>, members: Set<string>, options: Set<string>): void {
  const visit = (node: ts.Node): void => {
    // A type position does not need the runtime; a value does (new, call, instanceof, extends).
    const heritage = ts.isExpressionWithTypeArguments(node) && ts.isHeritageClause(node.parent) &&
      node.parent.token === ts.SyntaxKind.ExtendsKeyword && ts.isClassLike(node.parent.parent);
    if (ts.isTypeNode(node) && !heritage) return;
    // What is read from an object (`x.body`, `x["body"]`, `{ body } = x`), not what an init gives (`{ body: ... }`).
    const given = (ts.isPropertyAssignment(node.parent ?? node) || ts.isShorthandPropertyAssignment(node.parent ?? node)) &&
      (node.parent as ts.PropertyAssignment).name === node;
    if (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) (given ? options : members).add(node.text);
    if (ts.isIdentifier(node) && isWebGlobal(node, checker)) globals.add(node.text);
    // `import { Blob } from "native:buffer"` is the same class, whatever the program calls it.
    if (ts.isImportSpecifier(node) && !node.isTypeOnly && ["Blob", "File"].includes((node.propertyName ?? node.name).text) && isImportOfBuffer(node)) globals.add((node.propertyName ?? node.name).text);
    ts.forEachChild(node, visit);
  };
  visit(source);
}

function isImportOfBuffer(node: ts.ImportSpecifier): boolean {
  const from = node.parent.parent.parent;
  return ts.isImportDeclaration(from) && ts.isStringLiteral(from.moduleSpecifier) && from.moduleSpecifier.text === "native:buffer";
}

export const nativeWebFeature: FeatureModule<WebBindings, NativeWebRuntimeCapabilities> = {
  id: "native:web",
  collectBindings(program: ts.Program): WebBindings {
    const checker = program.getTypeChecker();
    const globals = new Set<string>();
    const members = new Set<string>();
    const options = new Set<string>();
    for (const source of program.getSourceFiles()) {
      if (!source.isDeclarationFile) collectSource(source, checker, globals, members, options);
    }
    const pieces = new Set<string>();
    for (const name of globals) {
      const piece = WEB_GLOBALS[name]?.piece;
      if (piece) pieces.add(piece);
    }
    if (WITH_BODY.some((name) => globals.has(name))) {
      for (const [member, piece] of Object.entries(MEMBER_PIECES)) if (members.has(member)) pieces.add(piece);
    }
    if (NETWORK.some((name) => globals.has(name)) && WITH_COOKIES.some((name) => options.has(name) || members.has(name))) pieces.add("cookies.ts");
    return { globals, pieces, needsSignal: globals.has("Request") && members.has("signal") };
  },
  androidPermissions: ({ globals }) => networkPermissions(NETWORK.some((name) => globals.has(name))),
  collectRuntimeCapabilities(params): void {
    params.manifest.nativeWeb.pieces = [...params.bindings.pieces].sort();
    if (params.bindings.globals.has("URL") || params.bindings.globals.has("URLSearchParams")) params.manifest.nativeUrl.used = true;
    if (params.bindings.needsSignal) params.manifest.nativeEvents.eventTarget = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeWebRuntimeCapabilities {
    return params.manifest.nativeWeb;
  },
  runtimeModules(params) {
    return params.capabilities.pieces.map((piece) => ({ entryPath: resolve(import.meta.dir, "runtime", piece) }));
  },
  transformStatements(params): TopLevelStmt[] {
    if (params.runtimeModules.length === 0) return params.statements;
    // The runtime calls the system through native:ffi/native:mem.
    return fillHooks(lowerSelfHostedRuntimeSystemCalls({
      statements: params.statements,
      orderedSources: params.orderedSources,
      checker: params.checker,
      topLevelRenames: params.topLevelRenames,
    }));
  },
  extendSkipNames(): void {},
};

function fillHooks(statements: TopLevelStmt[]): TopLevelStmt[] {
  const functions = new Set<string>();
  for (const stmt of statements) if (stmt.kind === "function") functions.add(stmt.name);
  const bodies = new Map(HOOKS.filter(([hook, target]) => functions.has(hook) && functions.has(target)));
  return statements.map((stmt) => {
    const target = stmt.kind === "function" ? bodies.get(stmt.name) : undefined;
    if (stmt.kind !== "function" || target === undefined) return stmt;
    return {
      ...stmt,
      body: [{
        kind: "return",
        value: { kind: "Call", callee: { kind: "Identifier", name: target }, args: stmt.params.map((name) => ({ kind: "Identifier", name })) },
      }],
    };
  });
}
