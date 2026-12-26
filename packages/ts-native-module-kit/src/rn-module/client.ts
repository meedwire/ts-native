import type { RnModuleContract } from "./contract.ts";

export function clientSource(contract: RnModuleContract): string {
  const exportedNames = new Set(contract.methods.map(method => method.name));
  let privateName = "__tsNative";
  while (exportedNames.has(privateName) || exportedNames.has(privateName + "Modules")) privateName += "_";
  return `import { NativeModules as ${privateName}Modules } from "react-native";
const ${privateName} = (() => {
const NativeModules = ${privateName}Modules;
const { JSON, Number, String, Error, TypeError, RangeError, encodeURIComponent, decodeURIComponent, parseInt } = globalThis;
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function encode(text) {
  const bytes = encodeURIComponent(text).replace(/%([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  let output = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes.charCodeAt(i), b = bytes.charCodeAt(i + 1), c = bytes.charCodeAt(i + 2);
    output += alphabet[a >> 2] + alphabet[((a & 3) << 4) | (Number.isNaN(b) ? 0 : b >> 4)];
    output += Number.isNaN(b) ? "=" : alphabet[((b & 15) << 2) | (Number.isNaN(c) ? 0 : c >> 6)];
    output += Number.isNaN(c) ? "=" : alphabet[c & 63];
  }
  return output;
}
function decode(text) {
  if (typeof text !== "string" || text.length === 0 || text.length > 2097152 || text.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) throw new Error("Invalid native response");
  let bytes = "", bits = 0, value = 0;
  for (const char of text) {
    if (char === "=") break;
    value = (value << 6) | alphabet.indexOf(char); bits += 6;
    if (bits >= 8) { bits -= 8; bytes += "%" + ((value >> bits) & 255).toString(16).padStart(2, "0"); }
  }
  return decodeURIComponent(bytes);
}
async function call(method, types, resultType, args) {
  if (args.length !== types.length) throw new TypeError(method + ": invalid argument count");
  const input = { version: 1, method, strings: [], numbers: [], booleans: [] };
  for (let i = 0; i < types.length; i++) {
    if (typeof args[i] !== types[i] || (types[i] === "number" && !Number.isFinite(args[i]))) throw new TypeError(method + ": invalid argument " + i);
    input[types[i] === "string" ? "strings" : types[i] === "number" ? "numbers" : "booleans"].push(args[i]);
  }
  const native = NativeModules[${JSON.stringify(contract.moduleName)}];
  if (!native || typeof native.invoke !== "function") throw new Error(${JSON.stringify(`${contract.moduleName} is not linked. Build the module, install pods where applicable, and rebuild the React Native app.`)});
  const wire = encode(JSON.stringify(input));
  if (wire.length > 2097152) throw new RangeError("Request exceeds 2 MiB");
  const response = JSON.parse(decode(await native.invoke(wire)));
  if (!response || response.ok !== true) throw new Error(response?.error || "Native operation failed");
  if (resultType === "void") return;
  if (typeof response.value !== resultType || (resultType === "number" && !Number.isFinite(response.value))) throw new Error(method + ": invalid native result");
  return response.value;
}
return call;
})();
${contract.methods.map(method => `export function ${method.name}(...args) { return ${privateName}(${JSON.stringify(method.name)}, ${JSON.stringify(method.parameters.map(p => p.type))}, ${JSON.stringify(method.result)}, args); }`).join("\n")}
`;
}

export function clientTypes(contract: RnModuleContract): string {
  return contract.methods.map(method => `export declare function ${method.name}(${method.parameters.map(p => `${p.name}: ${p.type}`).join(", ")}): Promise<${method.result}>;`).join("\n") + "\n";
}
