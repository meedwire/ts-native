import { createToolchain, type Toolchain } from './toolchain';
import { buildXcframework, type AppleFrameworkSpec } from './apple';
import {
  linkAndroidLibrary,
  buildReactNativeAndroidModule,
  androidNdkBin,
  type AndroidLibrarySpec,
  type ReactNativeAndroidModuleSpec,
} from './android';
import { linkWindowsLibrary, type WindowsLibrarySpec } from './windows';
export type { Toolchain, CompileTarget, CompileResult, LinkManifest, RunResult } from './toolchain';
export type { AppleFrameworkSpec, ApplePlatform } from './apple';
export type { AndroidLibrarySpec, ReactNativeAndroidModuleSpec } from './android';
export type { WindowsLibrarySpec } from './windows';
export type {
  AndroidBinding,
  AndroidBindingMethod,
  AndroidBindingParameter,
  AndroidBindingMethodSpec,
  AndroidBindingParameterSpec,
  AndroidBindingParameterType,
  AndroidBindingResultType,
  AndroidBindingOptions,
  AndroidBindingCxxArtifacts,
  AndroidCxxModuleOptions,
} from './react-native-android';
export {
  androidBindingCxxHeader,
  androidBindingCxxSource,
  androidBindingCxxCmake,
  androidBindingCxxArtifacts,
  defineAndroidBinding,
} from './react-native-android';
export { androidNdkBin };

/**
 * Um import por modulo. A raiz do consumidor entra uma vez e todo o resto —
 * descoberta do compilador, flags por alvo, manifesto de link, empacotamento —
 * deixa de ser problema de quem escreve o modulo.
 */
export function createModuleKit(moduleRoot: string) {
  const toolchain = createToolchain(moduleRoot);
  return {
    ...toolchain,
    buildXcframework: (spec: AppleFrameworkSpec) => buildXcframework(toolchain, spec),
    linkAndroidLibrary: (spec: AndroidLibrarySpec) => linkAndroidLibrary(toolchain, spec),
    linkWindowsLibrary: (spec: WindowsLibrarySpec) => linkWindowsLibrary(toolchain, spec),
    buildReactNativeAndroidModule: (spec: ReactNativeAndroidModuleSpec) =>
      buildReactNativeAndroidModule(toolchain, spec),
  };
}

export { generateRnModule, RN_PLATFORMS, validateRnPlatforms, type RnProject, type RnPlatform } from './rn-module/generate.ts';
export { readRnContract, moduleIdentity, type RnModuleContract, type RnMethod } from './rn-module/contract.ts';
