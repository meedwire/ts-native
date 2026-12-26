import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export interface WindowsModuleOptions {
  moduleName: string;
  library: string;
  dispatchImport: string;
}

/** A stable project identity lets several generated modules coexist in one RNW solution. */
function projectGuid(moduleName: string): string {
  const hash = createHash('sha256').update(`ts-native/rn-module/${moduleName}`).digest('hex').slice(0, 32);
  return `{${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20)}}`.toUpperCase();
}

/**
 * RNW requires a C++ registration expression in its generated autolinker. This
 * header only activates the TypeScript COM provider; dispatch, conversion and
 * module lifetime live in the shared TypeScript runtime template.
 *
 * Loading the provider directly avoids private WinMD generation, consumer
 * manifest edits, SDK-version-specific projections, and custom NuGet packages.
 */
export function windowsModuleFiles(options: WindowsModuleOptions): Record<string, string> {
  const { moduleName, library, dispatchImport } = options;
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(moduleName)) throw new Error('Windows moduleName must be an ASCII identifier.');
  if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(library)) throw new Error('Windows library must be an ASCII library name.');
  if (!/^\.\.?\/[A-Za-z0-9_./-]+$/.test(dispatchImport)) throw new Error('Windows dispatchImport must be a relative module path.');
  const entry = readFileSync(new URL('./windows-runtime.ts.template', import.meta.url), 'utf8')
    .replaceAll('__MODULE_NAME__', moduleName).replaceAll('__DISPATCH_IMPORT__', dispatchImport);
  return {
    'windows/entry.ts': entry,
    [`windows/${moduleName}Provider.h`]: `#pragma once
#include <windows.h>
#include <winstring.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Microsoft.ReactNative.h>

namespace winrt::${moduleName} {
inline Microsoft::ReactNative::IReactPackageProvider ReactPackageProvider() {
  // The TypeScript runtime and COM delegates intentionally live until process exit.
  // Search only application/system directories, never the process working directory.
  static HMODULE module = []() {
    HMODULE value = LoadLibraryExW(L"${library}.dll", nullptr,
      LOAD_LIBRARY_SEARCH_APPLICATION_DIR | LOAD_LIBRARY_SEARCH_DEFAULT_DIRS);
    if (!value) winrt::throw_last_error();
    return value;
  }();
  using GetActivationFactory = HRESULT (WINAPI *)(HSTRING, void**);
  auto activate = reinterpret_cast<GetActivationFactory>(GetProcAddress(module, "DllGetActivationFactory"));
  if (!activate) winrt::throw_last_error();
  winrt::Windows::Foundation::IActivationFactory factory{nullptr};
  winrt::hstring className{L"${moduleName}.ReactPackageProvider"};
  winrt::check_hresult(activate(reinterpret_cast<HSTRING>(winrt::get_abi(className)), winrt::put_abi(factory)));
  return factory.ActivateInstance<Microsoft::ReactNative::IReactPackageProvider>();
}
}
`,
    [`windows/${moduleName}.vcxproj`]: `<?xml version="1.0" encoding="utf-8"?>
<Project DefaultTargets="Build" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <ItemGroup Label="ProjectConfigurations">
    <ProjectConfiguration Include="Debug|x64"><Configuration>Debug</Configuration><Platform>x64</Platform></ProjectConfiguration>
    <ProjectConfiguration Include="Release|x64"><Configuration>Release</Configuration><Platform>x64</Platform></ProjectConfiguration>
  </ItemGroup>
  <PropertyGroup Label="Globals">
    <ProjectGuid>${projectGuid(moduleName)}</ProjectGuid>
    <ProjectName>${moduleName}</ProjectName>
    <RootNamespace>${moduleName}</RootNamespace>
    <Keyword>Win32Proj</Keyword>
  </PropertyGroup>
  <Import Project="$(VCTargetsPath)\\Microsoft.Cpp.Default.props" />
  <PropertyGroup Label="Configuration"><ConfigurationType>Utility</ConfigurationType></PropertyGroup>
  <Import Project="$(VCTargetsPath)\\Microsoft.Cpp.props" />
  <PropertyGroup>
    <TsNativeModuleRoot>$(MSBuildThisFileDirectory)..\\..\\</TsNativeModuleRoot>
    <TsNativeLibrary>$(MSBuildThisFileDirectory)${library}.dll</TsNativeLibrary>
    <TsNativeCommand Condition="'$(TsNativeCommand)' == ''">bun run build</TsNativeCommand>
  </PropertyGroup>
  <ItemGroup>
    <Content Include="$(TsNativeLibrary)">
      <Link>${library}.dll</Link>
      <TargetPath>${library}.dll</TargetPath>
      <CopyToOutputDirectory>PreserveNewest</CopyToOutputDirectory>
      <DeploymentContent>true</DeploymentContent>
    </Content>
  </ItemGroup>
  <Import Project="$(VCTargetsPath)\\Microsoft.Cpp.targets" />
  <Target Name="BuildTypeScriptModule" BeforeTargets="Build;GetCopyToOutputDirectoryItems">
    <Error Condition="'$(Platform)' != 'x64'" Text="ts-native Windows modules currently require the x64 target." />
    <Exec WorkingDirectory="$(TsNativeModuleRoot)" Command="$(TsNativeCommand) --platform windows" />
    <Error Condition="!Exists('$(TsNativeLibrary)')" Text="ts-native did not produce $(TsNativeLibrary)." />
  </Target>
  <!-- ProjectReference propagates this content to the app: no consumer imports. -->
  <Target Name="GetCopyToOutputDirectoryItems" DependsOnTargets="BuildTypeScriptModule" Returns="@(AllItemsFullPathWithTargetPath)">
    <ItemGroup>
      <AllItemsFullPathWithTargetPath Include="$(TsNativeLibrary)">
        <TargetPath>${library}.dll</TargetPath>
        <CopyToOutputDirectory>PreserveNewest</CopyToOutputDirectory>
        <DeploymentContent>true</DeploymentContent>
      </AllItemsFullPathWithTargetPath>
    </ItemGroup>
  </Target>
  <Target Name="GetPackagingOutputs" DependsOnTargets="BuildTypeScriptModule" Returns="@(PackagingOutputs)">
    <ItemGroup>
      <PackagingOutputs Include="$(TsNativeLibrary)"><TargetPath>${library}.dll</TargetPath><OutputGroup>ContentFiles</OutputGroup><ProjectName>$(ProjectName)</ProjectName></PackagingOutputs>
    </ItemGroup>
  </Target>
</Project>
`,
  };
}
