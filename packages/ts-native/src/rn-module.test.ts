import { afterAll, expect, setDefaultTimeout, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import {
  generateRnModule,
  moduleIdentity,
  readRnContract,
  validateRnPlatforms,
  type RnModuleContract,
} from '@meedwire/ts-native-module-kit';
import { clientSource } from '@meedwire/ts-native-module-kit/rn-module/client';

// Só para um processo que não termina: um limite curto mede a carga da máquina.
setDefaultTimeout(180_000);

const roots: string[] = [];
const repoRoot = resolve(import.meta.dir, '../../..');
const cli = resolve(repoRoot, 'packages/ts-native/src/index.ts');
// A React Native app with its packages installed: only then the test that asks the React Native CLI runs.
const rnExample = process.env.TS_NATIVE_RN_CLI_ROOT ?? '';
const hasRnCli = rnExample !== '' && existsSync(resolve(rnExample, 'node_modules/@react-native-community/cli-config'));

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function temporaryRoot(prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix));
  roots.push(root);
  return root;
}

function runCli(args: string[], cwd: string) {
  return spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
}

function fixtureContract(): RnModuleContract {
  return {
    moduleName: 'TsNativeProbe',
    library: 'rn_probe',
    methods: [
      { name: 'echo', parameters: [{ name: 'value', type: 'string' }], result: 'string' },
      { name: 'sum', parameters: [{ name: 'left', type: 'number' }, { name: 'right', type: 'number' }], result: 'number' },
      { name: 'enabled', parameters: [{ name: 'value', type: 'boolean' }], result: 'boolean' },
      { name: 'clear', parameters: [], result: 'void' },
    ],
  };
}

function makeClient(nativeModule?: { invoke: (wire: string) => Promise<string> | string }) {
  const source = clientSource(fixtureContract())
    .replace(/^import .* from "react-native";\n/m, 'const __tsNativeModules = NativeModules;\n')
    .replaceAll('export function ', 'function ');
  const NativeModules: Record<string, unknown> = nativeModule ? { TsNativeProbe: nativeModule } : {};
  return new Function('NativeModules', `${source}\nreturn { echo, sum, enabled, clear };`)(NativeModules) as {
    echo(value: string): Promise<string>;
    sum(left: number, right: number): Promise<number>;
    enabled(value: boolean): Promise<boolean>;
    clear(): Promise<void>;
  };
}

function encodeResponse(response: unknown): string {
  return Buffer.from(JSON.stringify(response), 'utf8').toString('base64');
}

test('CLI creates the requested RN module and emits platform autolinking files', () => {
  const parent = temporaryRoot('ts-native-create-rn-');
  const result = runCli(['create-rn-module', 'probe-module', '--platforms=android,ios,windows,macos', '--dir', parent, '--no-install'], parent);
  expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);

  const root = join(parent, 'probe-module');
  const manifest = JSON.parse(readFileSync(join(root, 'ts-native.json'), 'utf8')) as {
    name: string; template: string; platforms: string[];
  };
  expect(manifest).toEqual({ name: 'probe-module', template: 'rn-module', entry: 'src/native.ts', platforms: ['android', 'ios', 'windows', 'macos'] });
  expect(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name).toBe('probe-module');
  expect(readFileSync(join(root, 'dist/index.d.ts'), 'utf8')).toContain('export declare function hello(name: string): Promise<string>;');
  expect(existsSync(join(root, '.ts-native/react-native.config.cjs'))).toBe(true);
  expect(existsSync(join(root, '.ts-native/android/entry.ts'))).toBe(true);
  expect(existsSync(join(root, '.ts-native/apple/entry.ts'))).toBe(true);
  expect(existsSync(join(root, '.ts-native/apple/TsNativeProbeModule.podspec'))).toBe(true);
  expect(existsSync(join(root, 'TsNativeProbeModule.podspec'))).toBe(true);
  expect(readFileSync(join(root, 'TsNativeProbeModule.podspec'), 'utf8')).toContain('.ts-native/apple/TsNativeProbeModule.podspec');
  expect(existsSync(join(root, '.ts-native/windows/entry.ts'))).toBe(true);

  const generatedConfig = readFileSync(join(root, '.ts-native/react-native.config.cjs'), 'utf8');
  expect(generatedConfig).not.toContain('podspecPath');
  expect(generatedConfig).toContain('TsNativeProbeModule.vcxproj');
  expect(generatedConfig).toContain('TsNativeProbeModuleProvider.h');
  expect(readFileSync(join(root, 'react-native.config.js'), 'utf8')).toContain('.ts-native/react-native.config.cjs');
  const module = { exports: {} as { dependency?: { platforms?: Record<string, {
    sourceDir?: string; projects?: { cppHeaders: string[] }[];
  } | null> } } };
  const require = createRequire(import.meta.url);
  new Function('require', 'module', '__dirname', readFileSync(join(root, '.ts-native/react-native.config.cjs'), 'utf8'))(
    require, module, join(root, '.ts-native'),
  );
  const platforms = module.exports.dependency!.platforms!;
  expect(platforms.android?.sourceDir).toBe('./.ts-native/android');
  expect(platforms.ios).toEqual({});
  expect(platforms.macos).toEqual({});
  expect(platforms.windows?.sourceDir).toBe('./.ts-native/windows');
  expect(platforms.windows?.projects?.[0]?.cppHeaders).toEqual([join(root, '.ts-native/windows/TsNativeProbeModuleProvider.h')]);
});

test.skipIf(!hasRnCli)('React Native CLI discovers the generated Apple podspec and platform sources', () => {
  const parent = temporaryRoot('ts-native-rn-discovery-');
  const create = runCli(['create-rn-module', 'probe-module', '--platforms=android,ios,windows,macos', '--dir', parent, '--no-install'], parent);
  expect(create.status, `${create.stdout}\n${create.stderr}`).toBe(0);
  const moduleRoot = join(parent, 'probe-module');
  const consumer = join(parent, 'consumer');
  const modules = join(consumer, 'node_modules');
  mkdirSync(modules, { recursive: true });
  const rnPackage = resolve(rnExample, 'node_modules/react-native');
  writeFileSync(join(consumer, 'package.json'), JSON.stringify({
    name: 'rn-consumer', version: '1.0.0', private: true,
    dependencies: { 'probe-module': '1.0.0', 'react-native': '0.86.3' },
  }));
  symlinkSync(moduleRoot, join(modules, 'probe-module'), 'dir');
  symlinkSync(rnPackage, join(modules, 'react-native'), 'dir');

  const rnRequire = createRequire(join(rnExample, 'package.json'));
  const generated = createRequire(import.meta.url)(join(moduleRoot, '.ts-native/react-native.config.cjs')) as {
    dependency: { platforms: Record<string, Record<string, unknown> | null> };
  };
  const schema = rnRequire('@react-native-community/cli-config/build/schema') as {
    dependencyConfig: { validate: (value: unknown, options: { abortEarly: boolean }) => { error?: Error } };
  };
  expect(schema.dependencyConfig.validate(generated, { abortEarly: false }).error).toBeUndefined();
  const dependency = { root: moduleRoot, platforms: generated.dependency.platforms };
  const ios = rnRequire('@react-native-community/cli-platform-ios') as {
    dependencyConfig: (root: string, config?: Record<string, unknown>) => { podspecPath: string };
  };
  const android = rnRequire('@react-native-community/cli-platform-android') as {
    dependencyConfig: (root: string, config?: Record<string, unknown>) => { sourceDir: string };
  };
  expect(ios.dependencyConfig(dependency.root, dependency.platforms.ios ?? undefined)).toMatchObject({
    podspecPath: join(dependency.root, 'TsNativeProbeModule.podspec'),
  });
  expect(android.dependencyConfig(dependency.root, dependency.platforms.android ?? undefined), JSON.stringify({
    platform: dependency.platforms.android, generated: generated.dependency.platforms,
  }, null, 2)).toMatchObject({
    sourceDir: join(dependency.root, '.ts-native/android'),
  });
  expect(generated.dependency.platforms.windows).not.toBeNull();
});

test('package dry run includes runtime metadata and native artifacts but excludes build caches', () => {
  const parent = temporaryRoot('ts-native-rn-pack-');
  const create = runCli(['create-rn-module', 'pack-module', '--platforms=android,ios,windows,macos', '--dir', parent, '--no-install'], parent);
  expect(create.status, `${create.stdout}\n${create.stderr}`).toBe(0);
  const root = join(parent, 'pack-module');
  for (const path of [
    '.ts-native/android/src/main/jniLibs/arm64-v8a/libTsNativePackModuleCore.so',
    '.ts-native/artifacts/TsNativePackModuleCore.xcframework/Info.plist',
    '.ts-native/windows/TsNativePackModuleCore.dll',
    '.ts-native/android/build/generated/noise.s',
    '.ts-native/android/.gradle/cache.bin',
  ]) {
    const target = join(root, path);
    mkdirSync(join(target, '..'), { recursive: true });
    writeFileSync(target, 'fixture');
  }
  const packed = spawnSync('bun', ['pm', 'pack', '--dry-run', '--ignore-scripts'], { cwd: root, encoding: 'utf8' });
  expect(packed.status, `${packed.stdout}\n${packed.stderr}`).toBe(0);
  const output = `${packed.stdout}\n${packed.stderr}`;
  expect(output).toContain('TsNativePackModule.podspec');
  expect(output).toContain('libTsNativePackModuleCore.so');
  expect(output).toContain('TsNativePackModuleCore.xcframework/Info.plist');
  expect(output).toContain('TsNativePackModuleCore.dll');
  expect(output).not.toContain('noise.s');
  expect(output).not.toContain('cache.bin');
});

test('invalid platform arguments and existing nonempty directories are left untouched', () => {
  const parent = temporaryRoot('ts-native-create-rn-guard-');
  for (const platforms of ['android,unknown', 'android,ios,ios', ',,,']) {
    const result = runCli(['create-rn-module', 'rejected-module', `--platforms=${platforms}`, '--dir', parent, '--no-install'], parent);
    expect(result.status).not.toBe(0);
    expect(existsSync(join(parent, 'rejected-module'))).toBe(false);
  }

  const existing = join(parent, 'preserve-module');
  mkdirSync(existing);
  writeFileSync(join(existing, 'user-data.txt'), 'keep');
  const result = runCli(['create-rn-module', 'preserve-module', '--dir', parent, '--no-install'], parent);
  expect(result.status).not.toBe(0);
  expect(readFileSync(join(existing, 'user-data.txt'), 'utf8')).toBe('keep');
  expect(existsSync(join(existing, '.ts-native'))).toBe(false);
});

test('prepare-rn-module regenerates API and only the selected platform files', () => {
  const parent = temporaryRoot('ts-native-rn-prepare-');
  const create = runCli(['create-rn-module', 'selected-module', '--platforms=android,ios,windows', '--dir', parent, '--no-install'], parent);
  expect(create.status, `${create.stdout}\n${create.stderr}`).toBe(0);
  const root = join(parent, 'selected-module');
  const entry = join(root, 'src/native.ts');
  writeFileSync(entry, `export function greet(name: string): string { return "Hi " + name; }\n`);
  writeFileSync(join(root, '.ts-native/android/entry.ts'), 'stale generated platform file');
  writeFileSync(join(root, 'README.md'), 'authored README');

  const regenerate = runCli(['prepare-rn-module'], root);
  expect(regenerate.status, `${regenerate.stdout}\n${regenerate.stderr}`).toBe(0);
  expect(readFileSync(join(root, 'dist/index.d.ts'), 'utf8')).toBe('export declare function greet(name: string): Promise<string>;\n');
  expect(readFileSync(join(root, '.ts-native/android/entry.ts'), 'utf8')).not.toBe('stale generated platform file');
  expect(readFileSync(join(root, 'README.md'), 'utf8')).toBe('authored README');

  const manifestPath = join(root, 'ts-native.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { platforms: string[] };
  manifest.platforms = ['ios'];
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  const filtered = runCli(['prepare-rn-module'], root);
  expect(filtered.status, `${filtered.stdout}\n${filtered.stderr}`).toBe(0);
  expect(existsSync(join(root, '.ts-native/android/entry.ts'))).toBe(false);
  expect(existsSync(join(root, '.ts-native/windows/entry.ts'))).toBe(false);
  expect(existsSync(join(root, '.ts-native/apple/entry.ts'))).toBe(true);
  const filteredConfig = readFileSync(join(root, '.ts-native/react-native.config.cjs'), 'utf8');
  expect(filteredConfig).not.toContain('podspecPath');
  expect(filteredConfig).toContain('"android": null');
  expect(filteredConfig).toContain('"windows": null');
});

test('module contract and generator APIs are exported from the module kit', () => {
  expect(typeof generateRnModule).toBe('function');
  expect(typeof readRnContract).toBe('function');
  expect(typeof validateRnPlatforms).toBe('function');
  expect(moduleIdentity('secure-probe')).toEqual({ moduleName: 'TsNativeSecureProbe', library: 'rn_secure_probe' });
  expect(['a1', 'a-1', 'a-1-2', 'a-12', 'a1-2'].map(name => moduleIdentity(name).moduleName)).toEqual([
    'TsNativeA1', 'TsNativeA_1', 'TsNativeA_1_2', 'TsNativeA_12', 'TsNativeA1_2',
  ]);

  const root = temporaryRoot('ts-native-rn-contract-');
  const entry = join(root, 'native.ts');
  writeFileSync(entry, 'export function run(value: boolean): void { return; }\n');
  expect(readRnContract(entry, 'contract-probe')).toEqual({
    moduleName: 'TsNativeContractProbe', library: 'rn_contract_probe',
    methods: [{ name: 'run', parameters: [{ name: 'value', type: 'boolean' }], result: 'void' }],
  });
  expect(() => validateRnPlatforms(['ios', 'ios'])).toThrow('sem repeticoes');
  const reserved = join(root, 'reserved.ts');
  writeFileSync(reserved, 'export function globalThis(): boolean { return true; }\n');
  expect(() => readRnContract(reserved, 'contract-probe')).toThrow('nome de metodo duplicado ou reservado: globalThis');
});

test('generated client validates arguments, wire responses, and encoded transport at runtime', async () => {
  let received = '';
  const client = makeClient({
    invoke(wire) {
      received = wire;
      const request = JSON.parse(Buffer.from(wire, 'base64').toString('utf8')) as Record<string, unknown>;
      return encodeResponse({ ok: true, value: request.strings?.[0] });
    },
  });
  const payload = 'line\0break 🟩';
  expect(await client.echo(payload)).toBe(payload);
  const request = JSON.parse(Buffer.from(received, 'base64').toString('utf8')) as {
    version: number; method: string; strings: string[]; numbers: number[]; booleans: boolean[];
  };
  expect(request).toEqual({ version: 1, method: 'echo', strings: [payload], numbers: [], booleans: [] });

  const sum = makeClient({ invoke: () => encodeResponse({ ok: true, value: 42 }) });
  expect(await sum.sum(20, 22)).toBe(42);
  await expect(sum.sum(Number.NaN, 2)).rejects.toThrow('invalid argument 0');
  await expect(sum.sum(1, '2' as never)).rejects.toThrow('invalid argument 1');
  await expect(sum.sum(1)).rejects.toThrow('invalid argument count');

  const oversized = makeClient({ invoke: () => { throw new Error('should not be called'); } });
  await expect(oversized.echo('x'.repeat(1_600_000))).rejects.toThrow('Request exceeds 2 MiB');

  const missing = makeClient();
  await expect(missing.echo('x')).rejects.toThrow('is not linked');
  const malformed = makeClient({ invoke: () => 'not-base64!' });
  await expect(malformed.echo('x')).rejects.toThrow('Invalid native response');
  const failed = makeClient({ invoke: () => encodeResponse({ ok: false, error: 'native failure' }) });
  await expect(failed.echo('x')).rejects.toThrow('native failure');
  const wrongResult = makeClient({ invoke: () => encodeResponse({ ok: true, value: 'not-number' }) });
  await expect(wrongResult.sum(1, 2)).rejects.toThrow('invalid native result');
  const noResultCheck = makeClient({ invoke: () => encodeResponse({ ok: true, value: { ignored: true } }) });
  expect(await noResultCheck.clear()).toBeUndefined();
});

test('generated client keeps private transport helpers clear of exported method names', async () => {
  const contract: RnModuleContract = {
    moduleName: 'TsNativeCollisionProbe', library: 'rn_collision_probe',
    methods: ['encode', 'call', '__tsNative', '__tsNative_Modules', 'JSON', 'Number'].map(name => ({
      name, parameters: [], result: 'boolean' as const,
    })),
  };
  const source = clientSource(contract)
    .replace(/^import \{ NativeModules as ([A-Za-z_$][\w$]*) \} from "react-native";$/m, 'const $1 = NativeModules;')
    .replaceAll('export function ', 'function ');
  const client = new Function('NativeModules', `${source}\nreturn { encode, call, __tsNative, __tsNative_Modules, JSON, Number };`)({
    TsNativeCollisionProbe: { invoke: () => encodeResponse({ ok: true, value: true }) },
  }) as Record<string, () => Promise<boolean>>;
  for (const name of ['encode', 'call', '__tsNative', '__tsNative_Modules', 'JSON', 'Number']) {
    expect(client[name]).toBeFunction();
    await expect(client[name]()).resolves.toBe(true);
  }
});
