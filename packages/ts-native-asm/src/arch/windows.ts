/**
 * COFF serialization for the x86_64 compiler's private SysV calling convention.
 * Public Microsoft ABI exports and FFI calls cross generated assembly wrappers;
 * changing an object-file directive never changes a function's calling convention.
 */
export function finalizeWindowsAssembly(assembly: string): string {
  return assembly.split("\n").map((line) => {
    const directive = line.trim();
    if (directive === ".section __TEXT,__text") return ".text";
    if (directive.startsWith(".section __TEXT,__const") || directive.startsWith(".section __TEXT,__cstring") || directive.startsWith(".section __TEXT,__literal8")) return '.section .rdata,"dr"';
    if (directive === ".section __DATA,__data") return ".data";
    if (directive === ".section __DATA,__bss") return ".bss";
    if (directive.startsWith(".section __")) {
      throw new Error(`[asm:windows] unsupported object section: ${directive}`);
    }
    return line;
  }).join("\n");
}

export type HostAbiScalar = "integer" | "f32" | "f64";

/** Microsoft x64 entry to the compiler's private SysV body; scalar signatures only. */
export function emitWindowsHostEntry(symbol: string, parameters: readonly HostAbiScalar[], initializeOnce = false): string[] {
  const winGp = ["%rcx", "%rdx", "%r8", "%r9"];
  const sysvGp = ["%rdi", "%rsi", "%rdx", "%rcx", "%r8", "%r9"];
  const locations: string[] = [];
  let gp = 0;
  let fp = 0;
  let stack = 0;
  for (const kind of parameters) {
    if (kind !== "integer" && fp < 8) locations.push(`%xmm${fp++}`);
    else if (kind === "integer" && gp < 6) locations.push(sysvGp[gp++]!);
    else locations.push(`${stack++ * 8}(%rsp)`);
  }
  // RDI/RSI and XMM6-15 are nonvolatile in Microsoft x64, volatile in SysV.
  const fixedBytes = 16 + 160;
  const frameBytes = Math.ceil((fixedBytes + parameters.length * 8 + stack * 8) / 16) * 16;
  const rawOffset = (index: number) => -(fixedBytes + (index + 1) * 8);
  const lines = [
    ...(initializeOnce ? [".bss", ".p2align 3", ".L_ntsc_windows_initialized:", ".zero 8"] : []),
    ".text", `.globl ${symbol}`, `${symbol}:`,
    ...(initializeOnce ? ["cmpb $0, .L_ntsc_windows_initialized(%rip)", "jne .L_ntsc_windows_already_initialized", "movb $1, .L_ntsc_windows_initialized(%rip)"] : []), "pushq %rbp", "movq %rsp, %rbp", `subq $${frameBytes}, %rsp`, "movq %rdi, -8(%rbp)", "movq %rsi, -16(%rbp)"];
  for (let i = 6; i < 16; i++) lines.push(`movdqu %xmm${i}, ${-32 - (i - 6) * 16}(%rbp)`);
  for (let i = 0; i < parameters.length; i++) {
    const kind = parameters[i]!;
    if (i >= 4) lines.push(`movq ${48 + (i - 4) * 8}(%rbp), %rax`, `movq %rax, ${rawOffset(i)}(%rbp)`);
    else if (kind === "integer") lines.push(`movq ${winGp[i]}, ${rawOffset(i)}(%rbp)`);
    else lines.push(`${kind === "f32" ? "movss" : "movsd"} %xmm${i}, ${rawOffset(i)}(%rbp)`);
  }
  for (let i = 0; i < parameters.length; i++) {
    const location = locations[i]!;
    if (location.startsWith("%xmm")) lines.push(`${parameters[i] === "f32" ? "movss" : "movsd"} ${rawOffset(i)}(%rbp), ${location}`);
    else if (location.startsWith("%")) lines.push(`movq ${rawOffset(i)}(%rbp), ${location}`);
    else lines.push(`movq ${rawOffset(i)}(%rbp), %rax`, `movq %rax, ${location}`);
  }
  lines.push(`call _${symbol}`);
  for (let i = 6; i < 16; i++) lines.push(`movdqu ${-32 - (i - 6) * 16}(%rbp), %xmm${i}`);
  lines.push("movq -8(%rbp), %rdi", "movq -16(%rbp), %rsi", "movq %rbp, %rsp", "popq %rbp", "ret");
  if (initializeOnce) lines.push(".L_ntsc_windows_already_initialized:", "xorl %eax, %eax", "ret");
  lines.push('.section .drectve,"yn"', `.ascii " -export:${symbol}"`, ".text");
  return lines;
}

/** Private SysV FFI call to a Microsoft x64 function, including its shadow space. */
export function emitWindowsHostCall(label: string, target: string, parameters: readonly HostAbiScalar[], indirect = false): string[] {
  const sysvGp = ["%rdi", "%rsi", "%rdx", "%rcx", "%r8", "%r9"];
  const winGp = ["%rcx", "%rdx", "%r8", "%r9"];
  const outgoing = 32 + Math.max(0, parameters.length - 4) * 8;
  const frameBytes = Math.ceil((8 + parameters.length * 8 + outgoing) / 16) * 16;
  const rawOffset = (index: number) => -16 - index * 8;
  // Generated SysV code keeps pending temporaries on the machine stack, so its call sites are not
  // 16-byte aligned (the x86_64 backend does not pad them). Microsoft x64 callees (CRT, kernel32,
  // Vulkan) may use aligned SSE stores: realign here; every slot below is rbp- or rsp-relative.
  const lines = ["pushq %rbp", "movq %rsp, %rbp", `subq $${frameBytes}, %rsp`, "andq $-16, %rsp"];
  if (indirect) lines.push("movq %r11, -8(%rbp)");
  let gp = 0;
  let fp = 0;
  let stack = 0;
  for (let i = 0; i < parameters.length; i++) {
    const kind = parameters[i]!;
    if (kind !== "integer" && fp < 8) lines.push(`${kind === "f32" ? "movss" : "movsd"} %xmm${fp++}, ${rawOffset(i)}(%rbp)`);
    else if (kind === "integer" && gp < 6) lines.push(`movq ${sysvGp[gp++]}, ${rawOffset(i)}(%rbp)`);
    else lines.push(`movq ${16 + stack++ * 8}(%rbp), %rax`, `movq %rax, ${rawOffset(i)}(%rbp)`);
  }
  for (let i = 0; i < parameters.length; i++) {
    const kind = parameters[i]!;
    if (i >= 4) lines.push(`movq ${rawOffset(i)}(%rbp), %rax`, `movq %rax, ${32 + (i - 4) * 8}(%rsp)`);
    else if (kind === "integer") lines.push(`movq ${rawOffset(i)}(%rbp), ${winGp[i]}`);
    else lines.push(`${kind === "f32" ? "movss" : "movsd"} ${rawOffset(i)}(%rbp), %xmm${i}`);
  }
  if (indirect) lines.push("movq -8(%rbp), %r11");
  lines.push(indirect ? "call *%r11" : `call ${target}`, "movq %rbp, %rsp", "popq %rbp", "ret");
  return [
    ...(indirect ? [`movq ${target}, %r11`] : []),
    `call ${label}`, `jmp ${label}_done`, `${label}:`, ...lines, `${label}_done:`,
  ];
}

/**
 * The C runtime calls this public Win64 entry once while it loads the image: the entry is the first
 * of the constructor list (`.ctors`), which runs from its end to its beginning, so every C
 * constructor is done by then. In `.CRT$XCU` it ran before all of them, and the thread library
 * called a null pointer. `-include:__main` makes a linker without that list fail, not skip the program.
 */
export function emitWindowsRuntimeInitializer(): string[] {
  return ['.section .ctors,"dw"', '.p2align 3', '.quad main', '.section .drectve,"yn"', '.ascii " -include:__main"', '.text'];
}
