import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import type { Toolchain } from './toolchain';
import {
  androidBindingCxxArtifacts,
  type AndroidBinding,
} from './react-native-android';

/**
 * Link do `.so` e geração da superfície C++ do TurboModule RN. Nada aqui é de
 * um módulo específico.
 *
 * O compilador nao linka Android (host != alvo): ele DECLARA num manifesto o que
 * o link precisa — bibliotecas vindas de `native:link` no proprio TS e as fontes
 * de runtime que ele mesmo escolheu. Cabear qualquer uma das duas listas foi o
 * que fez este modulo quebrar quando o compilador ganhou `presentation_time.c`.
 */
export function androidNdkBin(): string {
  const sdk = process.env.ANDROID_HOME ?? join(homedir(), 'Library/Android/sdk');
  const ndk = process.env.ANDROID_NDK_HOME ?? join(sdk, 'ndk', readdirSync(join(sdk, 'ndk')).sort().at(-1)!);
  const host = process.platform === 'darwin' ? 'darwin-x86_64'
    : process.platform === 'win32' ? 'windows-x86_64' : 'linux-x86_64';
  return join(ndk, `toolchains/llvm/prebuilt/${host}/bin`);
}

export interface AndroidLibrarySpec {
  entry: string;
  /** Caminho final do `.so`, relativo a raiz do modulo. */
  out: string;
  /** Sem o `lib` e sem `.so`; vira `-Wl,-soname,lib<nome>.so`. */
  soname?: string;
  exportPrefixes?: string[];
  /** `artifacts/<nome>.s`; default deriva do `out`. */
  assemblyOut?: string;
  /**
   * Nivel de otimizacao do ntsc ao gerar o `.s` (default `O2`). Sem este campo
   * um `-O0` de quem chama era ignorado em silencio: o kit compilava sempre em
   * `O2` e o caminho de depuracao nao existia no Android.
   */
  optimize?: 'O0' | 'O1' | 'O2';
}

export interface ReactNativeAndroidModuleSpec extends AndroidLibrarySpec {
  binding?: AndroidBinding;
  /** Relative output directory for the generated C++ TurboModule. */
  cxxOut?: string;
}

function linkAndroidAssembly(
  kit: Toolchain,
  spec: AndroidLibrarySpec,
  built: ReturnType<Toolchain['compile']>,
): string {
  const output = resolve(kit.moduleRoot, spec.out);
  mkdirSync(dirname(output), { recursive: true });
  const clang = join(androidNdkBin(), `aarch64-linux-android24-clang${process.platform === 'win32' ? '.cmd' : ''}`);
  // O `-O2` daqui e do CLANG, e vale para as fontes de runtime em C que entram
  // no link; o codigo vindo do TypeScript ja saiu do ntsc no nivel de `optimize`.
  kit.runOrFail([clang, '-shared', '-O2',
    ...(spec.soname ? [`-Wl,-soname,lib${spec.soname}.so`] : []),
    '-Wl,-z,defs', '-Wl,-z,max-page-size=16384', built.assembly,
    ...built.manifest!.nativeRuntimeSources, ...built.manifest!.linkRequirements,
    '-o', output]);
  return output;
}

function compileAndroidAssembly(
  kit: Toolchain,
  spec: AndroidLibrarySpec,
  exportPrefixes = spec.exportPrefixes,
): ReturnType<Toolchain['compile']> {
  const assemblyOut = spec.assemblyOut
    ?? `artifacts/android-arm64/${spec.out.split('/').pop()!.replace(/^lib|\.so$/g, '')}.s`;
  return kit.compile({
    entry: spec.entry,
    out: assemblyOut,
    artifact: 'shared',
    platform: 'android',
    arch: 'arm64',
    link: false,
    exportPrefixes,
    ...(spec.optimize ? { optimize: spec.optimize } : {}),
  });
}

export function linkAndroidLibrary(kit: Toolchain, spec: AndroidLibrarySpec): string {
  return linkAndroidAssembly(kit, spec, compileAndroidAssembly(kit, spec));
}

/**
 * Builds the complete Android surface of a React Native module. A consumer
 * supplies one native TS entry and one binding contract; linking and C++
 * TurboModule generation stay in the module kit. Java source, JVM classfiles,
 * JARs and ReactPackage adapters are deliberately not part of this path.
 */
export function buildReactNativeAndroidModule(
  kit: Toolchain,
  spec: ReactNativeAndroidModuleSpec,
): { library: string; cxxModule: string; binding: AndroidBinding } {
  const exportPrefixes = spec.exportPrefixes ?? (spec.binding ? [`${spec.binding.library}_`] : []);
  const built = compileAndroidAssembly(kit, spec, exportPrefixes);
  const library = linkAndroidAssembly(kit, spec, built);

  const binding = spec.binding ?? built.manifest?.reactModules?.[0];
  if (!binding) {
    throw new Error('nenhum contrato native:react foi encontrado no entry Android');
  }

  if ((built.manifest?.nativeRuntimeSources.length ?? 0) > 0) {
    throw new Error(
      'O módulo RN C++ não pode ignorar fontes de runtime nativo; o kit precisa incorporá-las ao CMake antes do link.',
    );
  }

  const cxxRoot = resolve(kit.moduleRoot, spec.cxxOut ?? 'artifacts/android-rn');
  rmSync(cxxRoot, { recursive: true, force: true });
  mkdirSync(cxxRoot, { recursive: true });
    const generated = androidBindingCxxArtifacts(binding, {
    assembly: relative(kit.moduleRoot, built.assembly),
    linkRequirements: built.manifest?.linkRequirements ?? [],
  });
  writeFileSync(join(cxxRoot, `${binding.moduleName}.h`), generated.header);
  writeFileSync(join(cxxRoot, `${binding.moduleName}.cpp`), generated.source);
  const cxxModule = join(cxxRoot, 'CMakeLists.txt');
  writeFileSync(cxxModule, generated.cmake);
  return { library, cxxModule, binding };
}
