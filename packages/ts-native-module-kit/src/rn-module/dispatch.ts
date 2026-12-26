import type { RnModuleContract, RnValueType } from "./contract.ts";

const lanes: Record<RnValueType, string> = { string: "strings", number: "numbers", boolean: "booleans" };

/** JSON+base64 keeps Unicode and embedded NUL outside JNI modified-UTF8 semantics. */
export function dispatchSource(contract: RnModuleContract, entryImport: string): string {
  const calls = contract.methods.map((method, index) => {
    const counts = { string: 0, number: 0, boolean: 0 };
    const args = method.parameters.map(parameter => `input.${lanes[parameter.type]}[${counts[parameter.type]++}]`);
    const guard = Object.entries(counts).map(([type, count]) => `input.${lanes[type as RnValueType]}.length !== ${count}`).join(" || ");
    const invoke = `rnMethod${index}(${args.join(", ")})`;
    return `    if (input.method === ${JSON.stringify(method.name)}) {
      if (${guard}) throw new Error("Invalid argument count");
      ${method.result === "void" ? `${invoke};\n      return rnEncode(JSON.stringify({ ok: true, value: null }));` : `const value = ${invoke};\n      return rnEncode(JSON.stringify({ ok: true, value }));`}
    }`;
  }).join("\n");
  return `import "native:string";
import { encodeWire, decodeWire } from "./transport";
import { JSON } from "native:json";
import { ${contract.methods.map((method, index) => `${method.name} as rnMethod${index}`).join(", ")} } from ${JSON.stringify(entryImport)};

function rnEncode(value: string): string {
  return encodeWire(value);
}

export function dispatch(request: string): string {
  try {
    if (request.length > 2097152) throw new Error("Request exceeds 2 MiB");
    const text = decodeWire(request);
    const input = JSON.parse<{ version: number; method: string; strings: string[]; numbers: number[]; booleans: boolean[] }>(text);
    if (input.version !== 1) throw new Error("Unsupported module protocol");
${calls}
    throw new Error("Unknown native method");
  } catch (error) {
    return rnEncode(JSON.stringify({ ok: false, error: "Native operation failed" }));
  }
}
`;
}
