import { afterAll, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { appleModuleFiles } from './apple.ts';
import { dispatchSource } from './dispatch.ts';
import { readRnContract } from './contract.ts';

const roots: string[] = [];

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

test('generates an Objective-C runtime registration entry and Apple podspec', () => {
  const files = appleModuleFiles({
    moduleName: 'ExampleModule',
    library: 'example_module',
    dispatchImport: '../src/dispatch',
  });
  const entry = files['apple/entry.ts'];
  const podspec = files['apple/ExampleModule.podspec'];

  expect(entry).toContain("import { dispatch } from \"../src/dispatch\";");
  expect(entry).toContain("dispatch(encodedRequest)");
  expect(entry).toContain("'invoke:(NSString *)request resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject'");
  expect(entry).toContain("'invoke:resolve:reject:'");
  expect(entry).toContain("'__rct_export__invoke'");
  expect(entry).toContain("'RCTRegisterModule'");
  expect(entry).toContain("appleRequireMain();");
  expect(entry).toContain("linkFlag('-Wl,-init,_main')");
  expect(Object.keys(files).some((path) => /\.(m|mm|cpp)$/.test(path))).toBe(false);
  expect(podspec).toContain("s.vendored_frameworks = '.ts-native/artifacts/ExampleModuleCore.xcframework'");
  expect(podspec).not.toContain('pod_target_xcconfig');
  expect(podspec).toContain("s.module_name = \"example_module\"");
  expect(podspec).toContain("package['license'] || { :type => 'UNLICENSED' }");
  expect(podspec).not.toContain('example.invalid');
});

test('rejects names that cannot be used as an Objective-C class or pod module name', () => {
  expect(() => appleModuleFiles({
    moduleName: 'Bad-Name', library: 'example_module', dispatchImport: './dispatch',
  })).toThrow('moduleName must be a valid Objective-C identifier');
  expect(() => appleModuleFiles({
    moduleName: 'GoodName', library: '../bad', dispatchImport: './dispatch',
  })).toThrow('library must be a valid Objective-C identifier');
  expect(() => appleModuleFiles({
    moduleName: 'GoodName', library: 'good_name', dispatchImport: './dispatch\nfrom \'evil\'',
  })).toThrow('dispatchImport must be a non-empty single-line module specifier');
});

test('generated entry compiles through ts-native without linking an Apple binary', () => {
  const root = mkdtempSync(join(tmpdir(), 'ntsc-rn-apple-'));
  roots.push(root);
  mkdirSync(join(root, 'apple'), { recursive: true });
  mkdirSync(join(root, 'src'), { recursive: true });
  const files = appleModuleFiles({
    moduleName: 'ExampleModule',
    library: 'example_module',
    dispatchImport: '../src/dispatch',
  });
  writeFileSync(join(root, 'apple/entry.ts'), files['apple/entry.ts']);
  writeFileSync(join(root, 'src/dispatch.ts'),
    'export function dispatch(request: string): string { return request; }\n');

  const compiler = resolve(import.meta.dir, '../../../../cli.ts');
  const output = join(root, 'artifacts/apple-entry.s');
  const result = spawnSync(process.execPath, [compiler, 'compile', join(root, 'apple/entry.ts'),
    '-o', output, '--platform=ios', '--arch=arm64', '--format=macho', '--artifact=shared',
    '--no-link', '-O0'], { cwd: resolve(import.meta.dir, '../../../../'), encoding: 'utf8' });

  expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
  expect(existsSync(output)).toBe(true);
  const assembly = readFileSync(output, 'utf8');
  expect(assembly).toContain('RCTRegisterModule');
  expect(assembly).toContain('ExampleModule');
});

test('macOS host loads the framework entry and invokes the registered RN promise method', () => {
  if (process.platform !== 'darwin') return;
  const root = mkdtempSync(join(tmpdir(), 'ntsc-rn-apple-host-'));
  roots.push(root);
  mkdirSync(join(root, 'apple'), { recursive: true });
  mkdirSync(join(root, 'src'), { recursive: true });
  const files = appleModuleFiles({
    moduleName: 'ExampleModule',
    library: 'example_module',
    dispatchImport: '../src/dispatch',
  });
  const entry = join(root, 'apple/entry.ts');
  const dylib = join(root, 'ExampleModuleCore.dylib');
  const hostSource = join(root, 'host.m');
  const host = join(root, 'host');
  writeFileSync(entry, files['apple/entry.ts']);
  writeFileSync(join(root, 'src/transport.ts'), readFileSync(new URL('./transport.ts.template', import.meta.url), 'utf8'));
  const native = join(root, 'src/native.ts');
  writeFileSync(native, `export function echo(value: string): string { return value; }
export function add(a: number, b: number): number { return a + b; }
`);
  writeFileSync(join(root, 'src/dispatch.ts'), dispatchSource(readRnContract(native, 'apple-canary'), './native'));
  const requests = [
    { method: 'echo', strings: ['Olá 👋\u0000世界'], numbers: [], booleans: [] },
    { method: 'add', strings: [], numbers: [-3.5, 45.5], booleans: [] },
    { method: 'unknown', strings: [], numbers: [], booleans: [] },
  ].map((input) => {
    const request = Buffer.from(JSON.stringify({ version: 1, ...input }), 'utf8').toString('base64');
    const response = input.method === 'echo'
      ? { ok: true, value: 'Olá 👋\u0000世界' }
      : input.method === 'add' ? { ok: true, value: 42 } : { ok: false, error: 'Native operation failed' };
    return [request, Buffer.from(JSON.stringify(response), 'utf8').toString('base64')];
  });
  writeFileSync(hostSource, `#import <Foundation/Foundation.h>
#import <objc/message.h>
#import <objc/runtime.h>
#import <dlfcn.h>

@protocol RCTBridgeModule <NSObject> @end
@interface RCTProtocolAnchor : NSObject <RCTBridgeModule> @end
@implementation RCTProtocolAnchor @end
static Class registeredModule = Nil;
__attribute__((visibility("default"))) void RCTRegisterModule(Class cls) { registeredModule = cls; }

int main(int argc, const char **argv) {
  @autoreleasepool {
    if (argc != 8) return 10;
    void *library = dlopen(argv[1], RTLD_NOW | RTLD_GLOBAL);
    if (library == NULL) { fprintf(stderr, "%s\\n", dlerror()); return 11; }
    if (registeredModule == Nil) return 12;
    id instance = [[registeredModule alloc] init];
    if (![instance respondsToSelector:@selector(invoke:resolve:reject:)]) return 13;
    for (int index = 2; index + 1 < argc; index += 2) {
      __block NSString *resolved = nil;
      __block BOOL rejected = NO;
      void (^resolve)(id) = ^(id value) { resolved = value; };
      void (^reject)(id, id, id) = ^(id code, id message, id error) { rejected = YES; };
      ((void (*)(id, SEL, id, id, id))objc_msgSend)(
        instance, @selector(invoke:resolve:reject:), [NSString stringWithUTF8String:argv[index]], resolve, reject);
      if (rejected || ![resolved isEqualToString:[NSString stringWithUTF8String:argv[index + 1]]]) return 14;
    }
    puts("Apple RN host dispatch canary passed");
    return 0;
  }
}
`);

  const compiler = resolve(import.meta.dir, '../../../../cli.ts');
  const compile = spawnSync(process.execPath, [compiler, 'compile', entry, '-o', dylib,
    '--platform=darwin', '--artifact=shared', '-O0'], {
    cwd: resolve(import.meta.dir, '../../../../'), encoding: 'utf8',
  });
  expect(compile.status, `${compile.stdout}\n${compile.stderr}`).toBe(0);

  const buildHost = spawnSync('clang', [hostSource, '-framework', 'Foundation',
    '-Wl,-export_dynamic', '-o', host], { encoding: 'utf8' });
  expect(buildHost.status, `${buildHost.stdout}\n${buildHost.stderr}`).toBe(0);
  const runHost = spawnSync(host, [dylib, ...requests.flat()], { encoding: 'utf8' });
  expect(runHost.status, `${runHost.stdout}\n${runHost.stderr}`).toBe(0);
  expect(runHost.stdout.trim()).toBe('Apple RN host dispatch canary passed');
}, 30_000);

test('CocoaPods spec builds only the selected Apple slices and reads package metadata', () => {
  const files = appleModuleFiles({
    moduleName: 'ExampleModule',
    library: 'example_module',
    dispatchImport: '../src/dispatch',
  });
  const root = mkdtempSync(join(tmpdir(), 'ntsc-rn-apple-podspec-'));
  roots.push(root);
  const podRoot = join(root, '.ts-native');
  const appleRoot = join(podRoot, 'apple');
  const binRoot = join(root, 'bin');
  const framework = join(podRoot, 'artifacts', 'ExampleModuleCore.xcframework');
  const buildLog = join(root, 'build-command.txt');
  mkdirSync(appleRoot, { recursive: true });
  mkdirSync(binRoot, { recursive: true });
  writeFileSync(join(root, 'package.json'), JSON.stringify({
    name: 'rn-example', version: '2.3.4', description: 'Example package',
    license: 'UNLICENSED', author: 'Example Author',
  }));
  writeFileSync(join(root, 'ts-native.json'), JSON.stringify({
    name: 'rn-example', template: 'rn-module', entry: 'src/native.ts', platforms: ['android', 'ios'],
  }));
  const bun = join(binRoot, 'bun');
  writeFileSync(bun, '#!/bin/sh\nprintf "%s\\n" "$*" > "$NTSC_APPLE_TEST_BUILD_LOG"\nmkdir -p "$NTSC_APPLE_TEST_FRAMEWORK"\n');
  chmodSync(bun, 0o755);
  const path = join(appleRoot, 'ExampleModule.podspec');
  writeFileSync(path, files['apple/ExampleModule.podspec']);
  const rootPodspec = join(root, 'ExampleModule.podspec');
  writeFileSync(rootPodspec, "Pod::Spec.from_file(File.expand_path('.ts-native/apple/ExampleModule.podspec', __dir__))\n");
  const result = spawnSync('pod', ['ipc', 'spec', rootPodspec], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${binRoot}:${process.env.PATH ?? ''}`,
      NTSC_APPLE_TEST_BUILD_LOG: buildLog,
      NTSC_APPLE_TEST_FRAMEWORK: framework,
    },
  });
  if (result.error?.code === 'ENOENT') return;
  expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
  expect(readFileSync(buildLog, 'utf8').trim()).toBe('run build --platform=ios');
  expect(existsSync(framework)).toBe(true);
  const parsed = JSON.parse(result.stdout) as {
    name?: string;
    version?: string;
    summary?: string;
    homepage?: string;
    license?: string;
    authors?: string;
    vendored_frameworks?: string[];
    platforms?: Record<string, string>;
  };
  expect(parsed.name).toBe('ExampleModule');
  expect(parsed.version).toBe('2.3.4');
  expect(parsed.summary).toBe('Example package');
  expect(parsed.homepage).toBe(`file://${root}`);
  expect(parsed.license).toBe('UNLICENSED');
  expect(parsed.authors).toBe('Example Author');
  expect(parsed.vendored_frameworks).toContain('.ts-native/artifacts/ExampleModuleCore.xcframework');
  expect(parsed.platforms).toEqual({ ios: '15.1' });
});
