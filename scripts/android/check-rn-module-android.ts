#!/usr/bin/env bun
/** Real ART/JNI gate. Exit 2 means prerequisites unavailable, never a passing runtime gate. */
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createRnModule } from '../../packages/ts-native/src/create-rn-module';
import { buildRnModule } from '../../packages/ts-native/src/build-rn-module';
import { loadProject } from '../../packages/ts-native/src/project';
import { moduleIdentity } from '../../packages/ts-native-module-kit/src/rn-module/contract';
import { scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

function skip(message: string): never {
  console.error(`SKIP RN_MODULE_ANDROID_JNI: ${message}`);
  process.exit(2);
}
function run(command: string[], cwd?: string): string {
  const result = Bun.spawnSync(command, { cwd, stdout: 'pipe', stderr: 'pipe', env: process.env });
  const log = Buffer.concat([result.stdout, result.stderr]).toString();
  if (result.exitCode !== 0) throw new Error(`Command failed (${result.exitCode}): ${command[0]}\n${log.slice(-12000)}`);
  return log;
}
const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ??
  (process.platform === 'darwin' ? join(homedir(), 'Library/Android/sdk') :
    process.platform === 'win32' ? join(process.env.LOCALAPPDATA ?? homedir(), 'Android/Sdk') : join(homedir(), 'Android/Sdk'));
const executable = process.platform === 'win32' ? '.exe' : '';
const adb = join(sdk, 'platform-tools', `adb${executable}`);
const javac = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', `javac${executable}`) : Bun.which('javac');
if (!existsSync(adb)) skip('install Android SDK platform-tools or set ANDROID_HOME');
if (!javac || !existsSync(javac)) skip('install a JDK or set JAVA_HOME');
const versions = existsSync(join(sdk, 'build-tools')) ? readdirSync(join(sdk, 'build-tools'))
  .sort((a, b) => b.localeCompare(a, undefined, { numeric: true })) : [];
const d8 = versions.map(version => join(sdk, 'build-tools', version, process.platform === 'win32' ? 'd8.bat' : 'd8')).find(existsSync);
if (!d8) skip('install Android SDK build-tools with d8');
if (!process.env.ANDROID_NDK_HOME && !existsSync(join(sdk, 'ndk'))) skip('install the Android NDK');
process.env.ANDROID_HOME = sdk;
const serialFlag = process.argv.find(value => value.startsWith('--serial='))?.slice('--serial='.length);
const devices = run([adb, 'devices']).split(/\r?\n/).filter(line => /\sdevice$/.test(line)).map(line => line.split(/\s+/)[0]!);
const serial = serialFlag ?? process.env.ANDROID_SERIAL ?? (devices.length === 1 ? devices[0] : undefined);
if (!serial || !devices.includes(serial)) skip('connect one authorized device, or select it with --serial=<id> / ANDROID_SERIAL');
const device = (args: string[]) => run([adb, '-s', serial, ...args]);
const abi = device(['shell', 'getprop', 'ro.product.cpu.abi']).trim();
if (!['arm64-v8a', 'x86_64'].includes(abi)) skip(`device ABI ${abi} is outside this gate`);
const directory = scratchFolder('rn-module-android');
const remote = `/data/local/tmp/ts-native-rn-module-${process.pid}`;
try {
  const root = createRnModule({ name: 'jni-smoke', platforms: ['android'], parentDir: directory, install: false });
  buildRnModule(loadProject(root), ['android'], { optLevel: 'O2' });
  const { moduleName, library } = moduleIdentity('jni-smoke');
  const packageName = `dev.tsnative.${library}`;
  const source = join(directory, `${moduleName}Module.java`);
  const classes = join(directory, 'classes');
  const dex = join(directory, 'dex');
  mkdirSync(classes); mkdirSync(dex);
  writeFileSync(source, `package ${packageName};
public final class ${moduleName}Module {
  private native String invokeNative(String request);
  public static void main(String[] args) {
    try {
      System.load(args[0]);
      ${moduleName}Module module = new ${moduleName}Module();
      for (int call = 0; call < 100; call++) {
        String actual = module.invokeNative(args[1]);
        if (!actual.equals(args[2])) throw new AssertionError("JNI response mismatch: " + actual);
      }
      System.out.println("RN_MODULE_ANDROID_JNI_OK calls=100");
    } catch (Throwable error) { error.printStackTrace(); System.exit(1); }
  }
}
`);
  run([javac, '--release', '8', '-d', classes, source]);
  run([d8, '--min-api', '26', '--output', dex, join(classes, ...packageName.split('.'), `${moduleName}Module.class`)]);
  device(['shell', 'mkdir', '-p', remote]);
  const nativeLibrary = join(root, '.ts-native/android/src/main/jniLibs', abi, `lib${library}.so`);
  device(['push', nativeLibrary, join(dex, 'classes.dex'), `${remote}/`]);
  const envelope = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');
  const cases = [
    { name: 'add', strings: [], numbers: [19, 23], expected: { ok: true, value: 42 } },
    { name: 'hello', strings: ['João 🚀'], numbers: [], expected: { ok: true, value: 'Hello, João 🚀!' } },
    { name: 'hello', strings: ['A\0B'], numbers: [], expected: { ok: true, value: 'Hello, A\0B!' } },
    { name: 'unknown', strings: [], numbers: [], expected: { ok: false, error: 'Native operation failed' } },
  ];
  for (const sample of cases) {
    const request = envelope({ version: 1, method: sample.name, strings: sample.strings, numbers: sample.numbers, booleans: [] });
    const log = device(['shell', `CLASSPATH=${remote}/classes.dex`, 'app_process', '/data/local/tmp',
      `${packageName}.${moduleName}Module`, `${remote}/lib${library}.so`, request, envelope(sample.expected)]);
    if (!log.includes('RN_MODULE_ANDROID_JNI_OK calls=100')) throw new Error(`Missing runtime marker for ${sample.name}: ${log}`);
  }
  console.log(`PASS RN_MODULE_ANDROID_JNI abi=${abi} cases=4 calls=400 unicode=1 nul=1 errors=1`);
} finally {
  try { device(['shell', 'rm', '-rf', remote]); } catch { /* Preserve the original gate failure. */ }
  rmSync(directory, { recursive: true, force: true });
}
