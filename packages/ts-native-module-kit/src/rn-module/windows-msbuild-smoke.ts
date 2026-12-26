import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { windowsModuleFiles } from './windows';

/** A real VC++ consumer verifies ProjectReference deployment and RNW projection compatibility. */
export function verifyWindowsConsumer(directory: string, dll: string, projectionRoot: string): void {
  if (process.platform !== 'win32') throw new Error('The MSBuild consumer smoke requires Windows.');
  mkdirSync(directory, { recursive: true });
  for (const [name, contents] of Object.entries(windowsModuleFiles({
    moduleName: 'Totp', library: 'TotpCore', dispatchImport: '../dispatch',
  }))) {
    const path = join(directory, '.ts-native', name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
  }
  copyFileSync(dll, join(directory, '.ts-native/windows/TotpCore.dll'));
  // The compiler/linker gate built the DLL already. This isolates MSBuild's
  // build hook and deployment, without rebuilding the compiler in a fixture.
  writeFileSync(join(directory, 'package.json'), JSON.stringify({ scripts: {
    build: `bun -e "if (!require('fs').existsSync('.ts-native/windows/TotpCore.dll')) process.exit(1)"`,
  } }));
  writeFileSync(join(directory, 'main.cpp'), `#include ".ts-native/windows/TotpProvider.h"
#include <cstdio>
int main() {
  try {
    auto provider = winrt::Totp::ReactPackageProvider();
    if (!provider) return 2;
    std::puts("RN_MODULE_HEADER_ACTIVATION_OK");
    return 0;
  } catch (winrt::hresult_error const&) { return 3; }
}
`);
  const xml = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
  writeFileSync(join(directory, 'Consumer.vcxproj'), `<Project DefaultTargets="Build" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <ItemGroup Label="ProjectConfigurations"><ProjectConfiguration Include="Debug|x64"><Configuration>Debug</Configuration><Platform>x64</Platform></ProjectConfiguration></ItemGroup>
  <PropertyGroup Label="Globals"><ProjectGuid>{A965BAA5-AF48-45D5-821B-AF49A78B0B7C}</ProjectGuid><Keyword>Win32Proj</Keyword></PropertyGroup>
  <Import Project="$(VCTargetsPath)\\Microsoft.Cpp.Default.props" />
  <PropertyGroup Label="Configuration"><ConfigurationType>Application</ConfigurationType><PlatformToolset>v143</PlatformToolset><CharacterSet>Unicode</CharacterSet></PropertyGroup>
  <Import Project="$(VCTargetsPath)\\Microsoft.Cpp.props" />
  <PropertyGroup><OutDir>$(MSBuildThisFileDirectory)bin\\</OutDir><IntDir>$(MSBuildThisFileDirectory)obj\\</IntDir></PropertyGroup>
  <ItemDefinitionGroup>
    <ClCompile><LanguageStandard>stdcpp17</LanguageStandard><AdditionalIncludeDirectories>${xml(projectionRoot)};%(AdditionalIncludeDirectories)</AdditionalIncludeDirectories></ClCompile>
    <Link><AdditionalDependencies>windowsapp.lib;%(AdditionalDependencies)</AdditionalDependencies></Link>
  </ItemDefinitionGroup>
  <ItemGroup><ClCompile Include="main.cpp" /><ProjectReference Include=".ts-native\\windows\\Totp.vcxproj" /></ItemGroup>
  <Import Project="$(VCTargetsPath)\\Microsoft.Cpp.targets" />
</Project>
`);
  const msbuild = process.env.TS_NATIVE_MSBUILD ?? Bun.which('MSBuild.exe') ??
    'C:\\Program Files\\Microsoft Visual Studio\\2022\\Community\\MSBuild\\Current\\Bin\\MSBuild.exe';
  function run(command: string[]): string {
    const result = Bun.spawnSync(command, { cwd: directory, stdout: 'pipe', stderr: 'pipe', env: process.env });
    const log = Buffer.concat([result.stdout, result.stderr]).toString();
    if (result.exitCode !== 0) throw new Error(`Windows consumer smoke failed (${result.exitCode}):\n${log.slice(-10000)}`);
    return log;
  }
  run([msbuild, 'Consumer.vcxproj', '/p:Configuration=Debug', '/p:Platform=x64', '/p:PlatformToolset=v143', '/nologo', '/v:minimal']);
  if (!existsSync(join(directory, 'bin/TotpCore.dll'))) throw new Error('ProjectReference did not deploy TotpCore.dll to the consumer.');
  if (!run([join(directory, 'bin/Consumer.exe')]).includes('RN_MODULE_HEADER_ACTIVATION_OK')) {
    throw new Error('The generated RNW header did not activate the TypeScript provider.');
  }
}
