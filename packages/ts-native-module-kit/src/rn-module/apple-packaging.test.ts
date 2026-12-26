import { afterAll, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const roots: string[] = [];
const repoRoot = resolve(import.meta.dir, '../../../../');
const cli = resolve(repoRoot, 'packages/ts-native/src/index.ts');
const hasCocoaPods = process.platform === 'darwin' && spawnSync('pod', ['--version'], { encoding: 'utf8' }).status === 0;

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

test.skipIf(!hasCocoaPods)('CocoaPods resolves a fresh RN package and embeds its real XCFramework copy phase', () => {
  const root = mkdtempSync(join(tmpdir(), 'ntsc-rn-apple-package-'));
  roots.push(root);
  const moduleParent = join(root, 'modules');
  const moduleRoot = join(moduleParent, 'totp');
  const consumer = join(root, 'consumer');
  mkdirSync(moduleParent, { recursive: true });
  mkdirSync(consumer, { recursive: true });

  const created = spawnSync(process.execPath, [cli, 'create-rn-module', 'totp', '--platforms=ios', '--dir', moduleParent, '--no-install'], {
    cwd: root, encoding: 'utf8', timeout: 30_000,
  });
  expect(created.status, `${created.stdout}\n${created.stderr}`).toBe(0);
  // Exercise the normal package script without requiring a global Bun link or
  // installing anything into the user's package-manager environment.
  const bin = join(moduleRoot, 'node_modules/.bin');
  mkdirSync(bin, { recursive: true });
  symlinkSync(cli, join(bin, 'ts-native'));

  // Build from a fresh generated project so pod installation must consume the
  // compiler's real XCFramework; no fixture binary can satisfy this check.
  const built = spawnSync(process.execPath, [cli, 'build', '--platform=ios'], {
    cwd: moduleRoot, encoding: 'utf8', timeout: 240_000,
  });
  expect(built.status, `${built.stdout}\n${built.stderr}`).toBe(0);
  const framework = join(moduleRoot, '.ts-native/artifacts/TsNativeTotpCore.xcframework');
  expect(existsSync(join(framework, 'Info.plist'))).toBe(true);
  const frameworkInfo = join(framework, 'ios-arm64/TsNativeTotpCore.framework/Info.plist');
  expect(existsSync(frameworkInfo)).toBe(true);
  const bundleId = spawnSync('plutil', ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', frameworkInfo], { encoding: 'utf8' });
  expect(bundleId.status, `${bundleId.stdout}\n${bundleId.stderr}`).toBe(0);
  expect(bundleId.stdout.trim()).toBe('dev.tsnative.totp');
  expect(bundleId.stdout.trim()).not.toContain('_');

  const reactCore = join(consumer, 'react-core');
  mkdirSync(reactCore, { recursive: true });
  writeFileSync(join(reactCore, 'fixture.m'), 'void ts_native_react_core_fixture(void) {}\n');
  writeFileSync(join(reactCore, 'React-Core.podspec'), `Pod::Spec.new do |s|
  s.name = 'React-Core'
  s.version = '0.83.6'
  s.summary = 'Packaging-only React-Core dependency fixture'
  s.homepage = 'https://reactnative.dev'
  s.license = { :type => 'MIT' }
  s.author = 'React Native fixture'
  s.source = { :path => '.' }
  s.platform = :ios, '15.1'
  s.source_files = 'fixture.m'
end
`);
  writeFileSync(join(consumer, 'Podfile'), `install! 'cocoapods', :integrate_targets => false
platform :ios, '15.1'
target 'PackagingCanary' do
  pod 'TsNativeTotp', :path => '../modules/totp'
  pod 'React-Core', :path => './react-core'
end
`);
  const installed = spawnSync('pod', ['install', '--no-repo-update'], { cwd: consumer, env: { ...process.env, LANG: 'en_US.UTF-8' }, encoding: 'utf8', timeout: 120_000 });
  expect(installed.status, `${installed.stdout}\n${installed.stderr}`).toBe(0);

  const localSpec = join(consumer, 'Pods/Local Podspecs/TsNativeTotp.podspec.json');
  const parsed = JSON.parse(readFileSync(localSpec, 'utf8')) as {
    name: string; homepage: string; vendored_frameworks: string[];
  };
  expect(parsed.name).toBe('TsNativeTotp');
  expect(parsed.homepage).toBe(`file://${realpathSync(moduleRoot)}`);
  expect(parsed.vendored_frameworks).toContain('.ts-native/artifacts/TsNativeTotpCore.xcframework');
  expect(existsSync(join(consumer, 'Pods/Target Support Files/TsNativeTotp/TsNativeTotp-xcframeworks.sh'))).toBe(true);
  const copyScript = readFileSync(join(consumer, 'Pods/Target Support Files/TsNativeTotp/TsNativeTotp-xcframeworks.sh'), 'utf8');
  expect(copyScript).toContain('TsNativeTotpCore.xcframework/ios-arm64');
  expect(copyScript).toContain('install_xcframework');
  const project = readFileSync(join(consumer, 'Pods/Pods.xcodeproj/project.pbxproj'), 'utf8');
  expect(project).toContain('TsNativeTotp');
}, 300_000);
