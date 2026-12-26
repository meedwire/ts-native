import { expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { windowsModuleFiles } from './windows';
import { dispatchSource } from './dispatch';
import { readRnContract } from './contract';
import { verifyWindowsConsumer } from './windows-msbuild-smoke';

const root = resolve(import.meta.dir, '../../../..');

test('Windows COM provider compiles to x64 COFF assembly with public activation exports', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ts-native-rnw-'));
  try {
    const files = windowsModuleFiles({ moduleName: 'Totp', library: 'TotpCore', dispatchImport: '../dispatch' });
    for (const [name, content] of Object.entries(files)) {
      const file = join(directory, name);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);
    }
    const author = join(directory, 'author.ts');
    writeFileSync(author, `export function hello(name: string): string { return "Hello, " + name + "!"; }
export function add(left: number, right: number): number { return left + right; }
export function echo(value: string): string { return value; }
`);
    writeFileSync(join(directory, 'dispatch.ts'), dispatchSource(readRnContract(author, 'totp'), './author'));
    writeFileSync(join(directory, 'transport.ts'), readFileSync(new URL('./transport.ts.template', import.meta.url), 'utf8'));
    const result = Bun.spawnSync([process.execPath, join(root, 'cli.ts'), 'compile',
      join(directory, 'windows/entry.ts'), '-o', join(directory, 'provider'),
      '--platform=windows', '--arch=x86_64', '--format=coff', '--artifact=shared', '--no-link', '-O2'],
    { cwd: root, stdout: 'pipe', stderr: 'pipe', env: process.env });
    const log = Buffer.concat([result.stdout, result.stderr]).toString();
    expect(result.exitCode, log.slice(-12000)).toBe(0);
    const assembly = readFileSync(join(directory, 'provider.s'), 'utf8');
    expect(assembly).toContain('DllGetActivationFactory');
    expect(assembly).toContain('DllCanUnloadNow');
    expect(assembly).toContain('WindowsCreateString');
    expect(assembly).toContain('WindowsGetStringRawBuffer');
    expect(assembly).toContain('InitializeCriticalSection');
    expect(assembly).toContain('.section .ctors');
    expect(assembly).toContain('-export:DllGetActivationFactory');
    const manifest = JSON.parse(readFileSync(join(directory, 'provider.link.json'), 'utf8'));
    expect(manifest.linkRequirements).toContain('-lole32');
    expect(manifest.linkRequirements).toContain('-lapi-ms-win-core-winrt-string-l1-1-0');
    if (Bun.which('zig')) {
      const dll = join(directory, 'TotpCore.dll');
      const linked = Bun.spawnSync(['zig', 'cc', '-target', 'x86_64-windows-gnu', '-shared',
        '-O2', '-Werror', manifest.assembly, ...manifest.nativeRuntimeSources,
        ...manifest.linkRequirements, '-o', dll], { stdout: 'pipe', stderr: 'pipe' });
      expect(linked.exitCode, new TextDecoder().decode(linked.stderr).slice(-6000)).toBe(0);
      const bytes = readFileSync(dll);
      const pe = bytes.readUInt32LE(0x3c);
      expect(bytes.subarray(pe, pe + 4).toString('hex')).toBe('50450000');
      expect(bytes.readUInt16LE(pe + 4)).toBe(0x8664); // IMAGE_FILE_MACHINE_AMD64
      expect(bytes.readUInt16LE(pe + 22) & 0x2000).toBe(0x2000); // IMAGE_FILE_DLL
      expect(peExports(bytes)).toContain('DllGetActivationFactory');
      expect(peExports(bytes)).toContain('DllCanUnloadNow');
      const host = join(directory, 'windows-host-smoke.exe');
      const hostBuild = Bun.spawnSync(['zig', 'cc', '-target', 'x86_64-windows-gnu', '-O2', '-Werror',
        join(import.meta.dir, 'windows-host-smoke.c'), '-lapi-ms-win-core-winrt-string-l1-1-0', '-o', host],
      { stdout: 'pipe', stderr: 'pipe' });
      expect(hostBuild.exitCode, new TextDecoder().decode(hostBuild.stderr)).toBe(0);
      const runner = process.env.TS_NATIVE_WINDOWS_RUNNER;
      if (process.platform === 'win32' || runner) {
        const envelope = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');
        const longText = 'balanced-'.repeat(256); // Cross both HSTRING and base64 decoder leaf boundaries.
        const cases = [
          { method: 'add', strings: [], numbers: [19, 23], expected: { ok: true, value: 42 } },
          { method: 'hello', strings: ['João 🚀'], numbers: [], expected: { ok: true, value: 'Hello, João 🚀!' } },
          { method: 'hello', strings: ['A\0B'], numbers: [], expected: { ok: true, value: 'Hello, A\0B!' } },
          { method: 'unknown', strings: [], numbers: [], expected: { ok: false, error: 'Native operation failed' } },
          { method: 'echo', strings: [longText], numbers: [], expected: { ok: true, value: longText } },
        ];
        for (const sample of cases) {
          const request = envelope({ version: 1, method: sample.method, strings: sample.strings, numbers: sample.numbers, booleans: [] });
          const smoke = Bun.spawnSync([...(runner ? [runner] : []), host, dll, 'Totp', request, envelope(sample.expected)],
            { stdout: 'pipe', stderr: 'pipe', env: process.env });
          expect(smoke.exitCode, `${sample.method}: ${new TextDecoder().decode(smoke.stderr)}`).toBe(0);
          expect(new TextDecoder().decode(smoke.stdout)).toContain('RN_MODULE_WINRT_OK activation=1 registration=1 promises=100');
        }
      }
      if (process.platform === 'win32' && process.env.TS_NATIVE_RNW_PROJECTION) {
        verifyWindowsConsumer(join(directory, 'consumer'), dll, process.env.TS_NATIVE_RNW_PROJECTION);
      }
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
}, 120000);

test('Windows module identity and paths reject source/XML injection', () => {
  const options = { moduleName: 'Totp', library: 'TotpCore', dispatchImport: '../dispatch' };
  expect(() => windowsModuleFiles({ ...options, moduleName: 'Bad<Name' })).toThrow();
  expect(() => windowsModuleFiles({ ...options, library: '../Bad' })).toThrow();
  expect(() => windowsModuleFiles({ ...options, dispatchImport: "../bad';evil()" })).toThrow();
  const first = windowsModuleFiles(options)['windows/Totp.vcxproj'];
  const second = windowsModuleFiles({ ...options, moduleName: 'Other' })['windows/Other.vcxproj'];
  expect(first.match(/<ProjectGuid>(.*?)<\/ProjectGuid>/)?.[1])
    .not.toBe(second.match(/<ProjectGuid>(.*?)<\/ProjectGuid>/)?.[1]);
});

/** Read the PE export table itself, rather than matching symbol/debug strings. */
function peExports(bytes: Buffer): string[] {
  const header = bytes.readUInt32LE(0x3c);
  const sections = bytes.readUInt16LE(header + 6);
  const optional = header + 24;
  const sectionTable = optional + bytes.readUInt16LE(header + 20);
  function offset(rva: number): number {
    for (let index = 0; index < sections; index++) {
      const section = sectionTable + index * 40;
      const base = bytes.readUInt32LE(section + 12);
      const size = Math.max(bytes.readUInt32LE(section + 8), bytes.readUInt32LE(section + 16));
      if (rva >= base && rva < base + size) return bytes.readUInt32LE(section + 20) + rva - base;
    }
    throw new Error(`PE RVA outside all sections: ${rva}`);
  }
  const directory = offset(bytes.readUInt32LE(optional + 112));
  const count = bytes.readUInt32LE(directory + 24);
  const names = offset(bytes.readUInt32LE(directory + 32));
  return Array.from({ length: count }, (_, index) => {
    const start = offset(bytes.readUInt32LE(names + index * 4));
    return bytes.subarray(start, bytes.indexOf(0, start)).toString('ascii');
  });
}
