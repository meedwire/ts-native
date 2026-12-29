import { describe, expect, test } from "bun:test";
import { relative, resolve } from "node:path";
import ts from "typescript";
import { createNativeTsCompilerOptions } from "../../pipeline/compiler-options";
import { STRING_BYTES_TYPES } from "../../pipeline/features";

/**
 * The runtimes below handle text as UTF-8 bytes: protocol parsers, binary strings, native memory.
 * There a position is a byte, so a string is read only with byteLength, byteAt, byteSlice, byteIndexOf and
 * byteLastIndexOf. `length`, `charCodeAt`, `slice` and the rest count characters for the program, and a file that
 * mixes the two breaks on the first text above 0x7f.
 *
 * `units` lists the lines that count characters on purpose, each with the reason.
 */
const ROOT = resolve(import.meta.dir, "../../../../..");
const FEATURES = resolve(import.meta.dir, "..");

interface ByteLane {
  readonly files: string;
  readonly units?: Readonly<Record<string, string>>;
}

const BYTE_LANES: readonly ByteLane[] = [
  { files: "buffer/runtime/**/*.ts" },
  { files: "crypto/runtime/**/*.ts" },
  { files: "http/runtime/**/*.ts" },
  { files: "http2/runtime/**/*.ts" },
  { files: "https/runtime/**/*.ts" },
  { files: "net/runtime/**/*.ts" },
  { files: "tls/runtime/**/*.ts" },
  {
    files: "util/runtime/**/*.ts",
    units: {
      "text.length >= width": "util.inspect lines columns up by characters",
      "output[index]!.length": "util.inspect groups and breaks lines by characters",
      "open.length + base.length + 10": "util.inspect breaks lines by characters",
      "short && arg.length > 2": "util.parseArgs: a short option is one character",
      "arg.charAt(1)": "util.parseArgs: a short option is one character",
      "at < arg.length": "util.parseArgs: a short option is one character",
      "arg.charAt(at)": "util.parseArgs: a short option is one character",
      "arg.slice(at)": "util.parseArgs: a short option is one character",
      "short.length !== 1": "util.parseArgs: a short option is one character",
    },
  },
  { files: "fs/runtime/**/*.ts" },
  { files: "child_process/runtime/**/*.ts" },
  { files: "process/runtime/**/*.ts" },
  { files: "{os,path,querystring,dns,dgram,url}/runtime/**/*.ts" },
  { files: "{android,apple,c,exports}/runtime/**/*.ts" },
  { files: "web/runtime/**/*.ts" },
  { files: "json/runtime/**/*.ts", units: {
    "(text) <= 10": "JSON.stringify cuts the indentation at ten characters",
    "(text, 0, end)) < 10": "JSON.stringify cuts the indentation at ten characters",
  } },
  {
    files: "errors/runtime/**/*.ts",
    units: {
      "received.length > 28": "Node cuts the received string at 28 characters",
      "inspected.length > 128": "Node cuts the inspected value at 128 characters",
    },
  },
];

const UNIT_API = new Set(["length", "charCodeAt", "codePointAt", "charAt", "at", "slice", "substring", "substr", "indexOf", "lastIndexOf", "padStart", "padEnd"]);
const UNIT_FUNCTIONS = new Set([
  "stringLength", "stringCharCodeAt", "stringSlice", "stringIndexOf",
  "__ntsc_string_length_native",
]);
const BYTE_API = new Set(["byteLength", "byteAt", "byteSlice", "byteIndexOf", "byteLastIndexOf"]);
/** A lookup table of ASCII digits: a character and a byte are the same thing in it. */
const ASCII_TABLE = /^(?:hex|digits|HEX_DIGITS|__NTSC_\w*(?:HEX|BASE64|DIGITS))$/;

function isString(type: ts.Type): boolean {
  return (type.flags & ts.TypeFlags.StringLike) !== 0 || (type.isUnion() && type.types.every(isString));
}

const lanes = BYTE_LANES.map((lane) => ({
  files: [...new Bun.Glob(lane.files).scanSync(FEATURES)].filter((file) => !file.includes(".test.")).sort().map((file) => resolve(FEATURES, file)),
  name: lane.files,
  units: lane.units ?? {},
}));

// The program a runtime is compiled in: the byte view is declared, the rest of ts-native-types is not.
const program = ts.createProgram([...lanes.flatMap((lane) => lane.files), STRING_BYTES_TYPES], createNativeTsCompilerOptions());
const checker = program.getTypeChecker();

function findings(file: string, units: Readonly<Record<string, string>>, used: Set<string>): string[] {
  const source = program.getSourceFile(file);
  if (source === undefined) return [`${file}: not in the program`];
  const lines = source.text.split("\n");
  const out: string[] = [];
  const report = (node: ts.Node, what: string): void => {
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line;
    const text = (lines[line] ?? "").trim();
    const allowed = Object.keys(units).find((unit) => text.includes(unit));
    if (allowed !== undefined) used.add(allowed);
    else out.push(`${relative(ROOT, file)}:${line + 1} ${what}: ${text}`);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node)) {
      const name = node.name.text;
      const type = checker.getNonNullableType(checker.getTypeAtLocation(node.expression));
      if (isString(type)) {
        const table = name === "charAt" && ts.isIdentifier(node.expression) && ASCII_TABLE.test(node.expression.text);
        if (UNIT_API.has(name) && !table) report(node.name, `counts characters (.${name})`);
      } else if (BYTE_API.has(name) && (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) {
        report(node.name, `reads .${name} of an untyped value, which is undefined at run time`);
      }
    } else if (ts.isElementAccessExpression(node) && isString(checker.getNonNullableType(checker.getTypeAtLocation(node.expression)))) {
      report(node, "indexes characters");
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && UNIT_FUNCTIONS.has(node.expression.text)) {
      report(node, `counts characters (${node.expression.text})`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

describe("byte lane", () => {
  for (const lane of lanes) {
    test(lane.name, () => {
      expect(lane.files.length).toBeGreaterThan(0);
      const used = new Set<string>();
      expect(lane.files.flatMap((file) => findings(file, lane.units, used))).toEqual([]);
      expect(Object.keys(lane.units).filter((unit) => !used.has(unit))).toEqual([]);
    });
  }
});
