import { isExportedSharedSymbol } from "../exported-symbols.ts";

/** Serialize the x86 builder's decorated symbols for the ELF SysV ABI. */
export function finalizeX86ElfAssembly(assembly: string, shared = false): string {
  // Only unquoted assembly tokens are symbols. User string payloads, comments,
  // and compiler-private double-underscore labels must remain byte-for-byte.
  const source = assembly.split("\n").map(line => {
    const fragments = line.split(/("(?:[^"\\]|\\.)*"|#.*$)/);
    return fragments.map((fragment, index) => index % 2 ? fragment : fragment.replace(
      /(?<![\w.$])(_[A-Za-z][\w$]*|___snprintf_chk)(?![\w$])/g,
      symbol => symbol === "_start" ? symbol : symbol.slice(1),
    )).join("");
  }).join("\n");
  const visibleSource = shared ? source.replace(/^([ \t]*)\.globl ([A-Za-z_][\w$]*)$/gm,
    (line, indentation, symbol) => isExportedSharedSymbol(symbol, false) ? line : `${line}\n${indentation}.hidden ${symbol}`) : source;
  return visibleSource + '\n.section .note.GNU-stack,"",@progbits\n';
}
