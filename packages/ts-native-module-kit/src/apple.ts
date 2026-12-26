import { mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Toolchain } from './toolchain';

/**
 * Forma de `.framework` e `.xcframework` da Apple.
 *
 * NADA aqui e especifico de um modulo: layout de bundle (Versions/A e os tres
 * symlinks no macOS, plano no iOS), Info.plist, install_name, assinatura e a
 * juncao das fatias sao iguais para qualquer modulo. Esta separado do
 * modulo por isso: o segundo modulo consome igual, sem reescrita.
 *
 * O que NAO esta aqui e de proposito: compilar e linkar. Isso e do compilador,
 * e chega por callback.
 */
export type ApplePlatform = 'darwin' | 'ios' | 'ios-simulator';

export const APPLE_PLATFORMS: readonly ApplePlatform[] = ['darwin', 'ios', 'ios-simulator'];

export interface AppleFrameworkSpec {
  /** Nome do framework e do executavel dentro dele. */
  name: string;
  platforms?: readonly ApplePlatform[];
  bundleIdentifier: string;
  version: string;
  /** Versao minima por familia; o macOS difere do iOS. */
  minimumMacos: string;
  minimumIos: string;
  /** Produz o binario no caminho dado. Quem compila e o chamador. */
  build(platform: ApplePlatform, executable: string): void;
}

function infoPlist(spec: AppleFrameworkSpec, platform: ApplePlatform): string {
  const minimum = platform === 'darwin' ? spec.minimumMacos : spec.minimumIos;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>${spec.bundleIdentifier}</string>
<key>CFBundleExecutable</key><string>${spec.name}</string>
<key>CFBundleName</key><string>${spec.name}</string>
<key>CFBundlePackageType</key><string>FMWK</string>
<key>CFBundleShortVersionString</key><string>${spec.version}</string>
<key>CFBundleVersion</key><string>1</string>
<key>MinimumOSVersion</key><string>${minimum}</string>
</dict></plist>`;
}

/** Monta uma fatia `.framework` e devolve o caminho do bundle. */
function buildSlice(kit: Toolchain, spec: AppleFrameworkSpec, platform: ApplePlatform): string {
  const framework = resolve(kit.moduleRoot, 'artifacts/apple', platform, `${spec.name}.framework`);
  rmSync(framework, { recursive: true, force: true });
  // macOS usa bundle versionado; iOS e plano.
  const contents = platform === 'darwin' ? resolve(framework, 'Versions/A') : framework;
  const resources = platform === 'darwin' ? resolve(contents, 'Resources') : contents;
  mkdirSync(resources, { recursive: true });
  if (platform === 'darwin') {
    symlinkSync('A', resolve(framework, 'Versions/Current'));
    symlinkSync(`Versions/Current/${spec.name}`, resolve(framework, spec.name));
    symlinkSync('Versions/Current/Resources', resolve(framework, 'Resources'));
  }

  const executable = resolve(contents, spec.name);
  spec.build(platform, executable);
  // O `.s` fica ao lado do bundle, nao dentro dele.
  renameSync(`${executable}.s`, resolve(kit.moduleRoot, 'artifacts/apple', platform, `${spec.name}.s`));

  // Guarda: a versao minima vem do AMBIENTE (MACOSX_DEPLOYMENT_TARGET) e do
  // `-target` do CLI. Ja saiu um framework com minos 26.0 em vez de 12.0 porque
  // o env nao chegou ao processo filho — erro invisivel ate alguem rodar
  // `otool -l`, e fatal para quem instala numa versao mais antiga.
  const expected = platform === 'darwin' ? spec.minimumMacos : spec.minimumIos;
  const inspection = kit.run(['otool', '-l', executable]);
  if (inspection.exitCode !== 0) throw new Error(`otool failed for ${executable}: ${inspection.log}`);
  const loadCommands = inspection.log;
  const minos = /minos\s+([0-9.]+)/.exec(loadCommands)?.[1];
  if (minos !== expected) {
    throw new Error(`${platform}: versao minima ${minos ?? '(ausente)'} != ${expected} declarada`);
  }

  const rpath = `@rpath/${spec.name}.framework/${platform === 'darwin' ? 'Versions/A/' : ''}${spec.name}`;
  kit.runOrFail(['install_name_tool', '-id', rpath, executable]);
  writeFileSync(resolve(resources, 'Info.plist'), infoPlist(spec, platform));
  kit.runOrFail(['codesign', '--force', '--sign', '-', framework]);
  return framework;
}

/** Monta as tres fatias e junta no `.xcframework`. Devolve o caminho final. */
export function buildXcframework(kit: Toolchain, spec: AppleFrameworkSpec): string {
  const slices: string[] = [];
  for (const platform of spec.platforms ?? APPLE_PLATFORMS) slices.push('-framework', buildSlice(kit, spec, platform));
  const output = resolve(kit.moduleRoot, 'artifacts', `${spec.name}.xcframework`);
  rmSync(output, { recursive: true, force: true });
  kit.runOrFail(['xcodebuild', '-create-xcframework', ...slices, '-output', output]);
  return output;
}
