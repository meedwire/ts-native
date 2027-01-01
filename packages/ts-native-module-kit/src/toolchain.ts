import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { AndroidBinding } from './react-native-android';

/**
 * Ponto unico de contato com o ts-native: o comando do compilador, as flags de cada alvo e o manifesto de link. O compilador e a dependencia
 * deste pacote, achada por nome.
 */
const COMPILER = Bun.resolveSync('@meedwire/ts-native-compiler/cli', import.meta.dir);

export interface RunResult {
  log: string;
  exitCode: number;
}

export interface LinkManifest {
  assembly: string;
  /** `-framework X`, `-lY`, flags cruas — declarados via `native:link` no proprio TS. */
  linkRequirements: string[];
  /** Fontes de runtime que o COMPILADOR escolheu; nunca cabear. */
  nativeRuntimeSources: string[];
  linkPthread: boolean;
  /** Windows: DLL de sistema -> simbolos que o TS importa por `foreign.lib("<dll>")`. */
  importLibraries?: Record<string, string[]>;
  reactModules?: AndroidBinding[];
}

export interface CompileTarget {
  entry: string;
  /** Com `link:false` o compilador escreve `<out>.s` e `<out>.link.json`. */
  out: string;
  platform?: 'darwin' | 'ios' | 'ios-simulator' | 'android' | 'linux' | 'windows';
  arch?: 'arm64' | 'x86_64' | 'armv7';
  artifact?: 'shared' | 'executable';
  format?: 'macho' | 'elf' | 'coff';
  optimize?: 'O0' | 'O1' | 'O2';
  /** false => `--no-link`: quem linka e o chamador (Android, Windows, cross). */
  link?: boolean;
  exportPrefixes?: string[];
}

export interface CompileResult {
  assembly: string;
  output: string;
  /** Presente quando o compilador NAO linkou. */
  manifest?: LinkManifest;
}

export interface Toolchain {
  moduleRoot: string;
  run(args: string[], options?: { cwd?: string; inherit?: boolean }): RunResult;
  runOrFail(args: string[], options?: { cwd?: string; inherit?: boolean }): string;
  compile(target: CompileTarget): CompileResult;
  expectMarkers(binary: string, markers: string[]): string;
}

export function createToolchain(moduleRoot: string): Toolchain {
  function run(args: string[], options: { cwd?: string; inherit?: boolean } = {}): RunResult {
    const cwd = options.cwd ?? moduleRoot;
    // `Bun.spawnSync` NAO herda `process.env`: sem isto o filho nao ve
    // MACOSX_DEPLOYMENT_TARGET, ANDROID_HOME nem ZIG. Custou um framework saindo
    // com minos 26.0 em vez de 12.0 — falha que so aparece em `otool -l`.
    const env = { ...process.env } as Record<string, string>;
    // Colisao de simbolo de topo e erro para quem usa o kit: o escopo do emissor
    // e global e plano, e duas const homonimas fazem as funcoes dos dois modulos
    // lerem o slot do ultimo, sem erro nenhum.
    env.NTSC_STRICT_TOPLEVEL_SYMBOLS ??= '1';
    if (options.inherit) {
      const result = Bun.spawnSync(args, { cwd, env, stdout: 'inherit', stderr: 'inherit' });
      return { log: '', exitCode: result.exitCode ?? 1 };
    }
    const result = Bun.spawnSync(args, { cwd, env, stdout: 'pipe', stderr: 'pipe' });
    const log = new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr);
    return { log, exitCode: result.exitCode ?? 1 };
  }

  function runOrFail(args: string[], options: { cwd?: string; inherit?: boolean } = {}): string {
    const { log, exitCode } = run(args, options);
    if (log) process.stdout.write(log);
    if (exitCode !== 0) throw new Error(`comando falhou (${exitCode}): ${args.join(' ')}`);
    return log;
  }

  function compile(target: CompileTarget): CompileResult {
    const entry = resolve(moduleRoot, target.entry);
    const output = resolve(moduleRoot, target.out);
    mkdirSync(dirname(output), { recursive: true });
    const link = target.link !== false;
    const args = [process.execPath, COMPILER, 'compile', entry, '-o', output, `-${target.optimize ?? 'O2'}`];
    if (target.artifact) args.push(`--artifact=${target.artifact}`);
    if (target.platform) args.push(`--platform=${target.platform}`);
    if (target.arch) args.push(`--arch=${target.arch}`);
    if (target.format) args.push(`--format=${target.format}`);
    for (const prefix of target.exportPrefixes ?? []) args.push(`--export-prefix=${prefix}`);
    if (!link) args.push('--no-link');
    // Num terminal o compilador mostra ali em que ponto esta.
    runOrFail(args, { inherit: process.stderr.isTTY === true });

    const assembly = output.endsWith('.s') ? output : `${output}.s`;
    if (link) return { assembly, output };
    const manifestPath = `${assembly.replace(/\.s$/, '')}.link.json`;
    return { assembly, output, manifest: JSON.parse(readFileSync(manifestPath, 'utf8')) as LinkManifest };
  }

  /**
   * Roda um binario compilado e exige os marcadores. `[runtime]` na saida e
   * sempre falha: o runtime so imprime isso quando algo escapou.
   */
  function expectMarkers(binary: string, markers: string[]): string {
    const { log, exitCode } = run([resolve(moduleRoot, binary)]);
    process.stdout.write(log);
    if (exitCode !== 0) throw new Error(`${binary} saiu com ${exitCode}`);
    if (log.includes('[runtime]')) throw new Error(`${binary}: excecao de runtime na saida`);
    for (const marker of markers) {
      if (!log.includes(marker)) throw new Error(`${binary}: marcador ausente "${marker}"`);
    }
    return log;
  }

  return { moduleRoot, run, runOrFail, compile, expectMarkers };
}
