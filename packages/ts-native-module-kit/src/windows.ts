import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Toolchain } from './toolchain';

/**
 * Link da `.dll`/`.exe` do Windows. Igual ao Android: o compilador nao linka
 * (host != alvo), entao bibliotecas e fontes de runtime vem do manifesto — nunca
 * cabeadas. O modulo so diz qual entry e se e biblioteca ou executavel.
 */
export interface WindowsLibrarySpec {
  entry: string;
  /** Nome do artefato, sem extensao. */
  name: string;
  /** true => `.dll`; false => `.exe`. */
  shared: boolean;
  outputDirectory?: string;
  /**
   * Nivel de otimizacao do ntsc ao gerar o `.s` (default `O2`). Sem este campo
   * um `-O0` de quem chama era ignorado em silencio.
   */
  optimize?: 'O0' | 'O1' | 'O2';
  /** Programa de janela: o sistema nao abre um console para ele. */
  window?: boolean;
  /** Mais fontes (`.s`, `.c`) para o mesmo link, como os recursos do programa. */
  sources?: string[];
}

/**
 * Gera uma biblioteca de importacao por DLL usada em `foreign.lib("<dll>")`: um
 * `.def` com so os simbolos que o TS declarou e `zig dlltool` (llvm-dlltool). O
 * caminho e UM so para toda DLL, tenha o zig o `.def` dela ou nao (`vulkan-1` nao
 * tem), e a ligacao resolve por nome sem `LoadLibrary`. x64 nao decora nomes.
 */
export function writeWindowsImportLibraries(
  kit: Toolchain,
  importLibraries: Record<string, string[]> | undefined,
  directory: string,
): string[] {
  const cc = process.env.ZIG ?? 'zig';
  mkdirSync(directory, { recursive: true });
  const libraries: string[] = [];
  for (const [dll, symbols] of Object.entries(importLibraries ?? {})) {
    if (symbols.length === 0) continue;
    const def = join(directory, `${dll}.def`);
    const lib = join(directory, `${dll}.import.lib`);
    writeFileSync(def, `LIBRARY ${dll.includes(".") ? dll : `${dll}.dll`}\nEXPORTS\n${symbols.map((symbol) => `  ${symbol}`).join('\n')}\n`);
    kit.runOrFail([cc, 'dlltool', '-m', 'i386:x86-64', '-d', def, '-l', lib]);
    libraries.push(lib);
  }
  return libraries;
}

export function linkWindowsLibrary(kit: Toolchain, spec: WindowsLibrarySpec): string {
  const directory = spec.outputDirectory ?? 'artifacts/windows-x86_64';
  const built = kit.compile({
    entry: spec.entry, out: `${directory}/${spec.name}.s`,
    // Uma janela tem o proprio laco; um programa de terminal espera os timers antes de terminar.
    artifact: spec.shared || spec.window ? 'shared' : 'executable', platform: 'windows', arch: 'x86_64', format: 'coff', link: false,
    ...(spec.optimize ? { optimize: spec.optimize } : {}),
  });
  const cc = process.env.ZIG ?? 'zig';
  const output = resolve(kit.moduleRoot, directory, `${spec.name}.${spec.shared ? 'dll' : 'exe'}`);
  const importLibraries = writeWindowsImportLibraries(
    kit, built.manifest!.importLibraries, resolve(kit.moduleRoot, directory, `${spec.name}.imports`));
  // O compilador fornece a entry da CRT; o linker escolhe PE EXE ou DLL. O `-O2`
  // e do zig cc, para as fontes de runtime em C; o codigo do TypeScript ja veio
  // do ntsc no nivel de `optimize`.
  kit.runOrFail([cc, 'cc', '-target', 'x86_64-windows-gnu', ...(spec.shared ? ['-shared'] : []), ...(spec.window ? ['-Wl,--subsystem,windows'] : []),
    '-O2', '-Werror', built.assembly, ...(spec.sources ?? []),
    ...built.manifest!.nativeRuntimeSources, ...importLibraries, ...built.manifest!.linkRequirements, '-o', output]);
  return output;
}
