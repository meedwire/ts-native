/**
 * Generates the Apple side of a React Native native module.
 *
 * The React Native bridge is implemented in TypeScript and registers itself
 * through the Objective-C runtime. The generated files contain no Objective-C
 * or C++ source; the framework is supplied by the ts-native build pipeline.
 */
export interface AppleModuleFilesOptions {
  /** React Native module name and Objective-C runtime class name. */
  moduleName: string;
  /** Stable package/module identifier used by CocoaPods. */
  library: string;
  /** Import specifier for the generated common `dispatch(request)` function. */
  dispatchImport: string;
}

function validateIdentifier(value: string, field: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) {
    throw new Error(`${field} must be a valid Objective-C identifier: ${value}`);
  }
  return value;
}

function validateImport(value: string): string {
  if (!value.trim() || value.includes('\n') || value.includes('\r')) {
    throw new Error('dispatchImport must be a non-empty single-line module specifier');
  }
  return value;
}

function appleEntry(options: AppleModuleFilesOptions): string {
  const moduleName = JSON.stringify(options.moduleName);
  const dispatchImport = JSON.stringify(options.dispatchImport);
  return `import "native:string";
import { console } from "native:console";
import { abi, foreign, type ptr, type usize, type utf8, type i32 } from "native:ffi";
import { mem } from "native:mem";
import { library, linkFlag } from "native:link";
import { dispatch } from ${dispatchImport};

// React Native discovers this module when the framework is loaded. The runtime
// class stays alive for the process lifetime, matching RN's registration ABI.
library('objc');

const apple = foreign.lib('c');
const appleClass = apple.fn<(name: utf8) => ptr>('objc_getClass');
const appleMeta = apple.fn<(object: ptr) => ptr>('object_getClass');
const appleAllocate = apple.fn<(parent: ptr, name: utf8, extra: usize) => ptr>('objc_allocateClassPair');
const appleRegister = apple.fn<(cls: ptr) => void>('objc_registerClassPair');
const appleSelector = apple.fn<(name: utf8) => ptr>('sel_registerName');
const appleProtocol = apple.fn<(name: utf8) => ptr>('objc_getProtocol');
const appleAddProtocol = apple.fn<(cls: ptr, protocol: ptr) => i32>('class_addProtocol');
const appleAddMethod = apple.fn<(cls: ptr, selector: ptr, callback: ptr, types: utf8) => i32>('class_addMethod');
const appleString = apple.fn<(receiver: ptr, selector: ptr, value: utf8) => ptr>('objc_msgSend');
const appleSend = apple.fn<(receiver: ptr, selector: ptr) => ptr>('objc_msgSend');
const appleText = apple.fn<(receiver: ptr, selector: ptr) => utf8>('objc_msgSend');
const appleLookup = apple.fn<(handle: ptr, symbol: utf8) => ptr>('dlsym');
const appleMainThread = apple.fn<() => i32>('pthread_main_np');
const appleMalloc = apple.fn<(size: usize) => ptr>('malloc');
const appleStrdup = apple.fn<(text: utf8) => ptr>('strdup');
const appleResolveBlock = foreign.indirect<(block: ptr, value: ptr) => void>();
const appleRejectBlock = foreign.indirect<(block: ptr, code: ptr, message: ptr, error: ptr) => void>();
const appleRegisterModule = foreign.indirect<(cls: ptr) => void>();
let appleModuleName: ptr = 0;

function appleRetainedString(value: string): ptr {
  return appleSend(
    appleString(appleClass('NSString'), appleSelector('stringWithUTF8String:'), value),
    appleSelector('retain'),
  );
}

// RCTMethodInfo owns both C strings. It and its strings live as long as the
// registered class, so RN may inspect the metadata after registration returns.
function appleMethodInfo(name: string, signature: string): ptr {
  const info = appleMalloc(24);
  if (mem.addr(info) === 0) throw new Error('Could not allocate React Native method metadata');
  const methodName = appleStrdup(name);
  const methodSignature = appleStrdup(signature);
  if (mem.addr(methodName) === 0 || mem.addr(methodSignature) === 0) {
    throw new Error('Could not retain React Native method metadata');
  }
  mem.writeUsize(info, 0, mem.addr(methodName));
  mem.writeUsize(info, 8, mem.addr(methodSignature));
  mem.writeU8(info, 16, 0);
  return info;
}

const appleInvokeInfo = appleMethodInfo(
  'invoke',
  'invoke:(NSString *)request resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject',
);
const appleErrorCode = appleRetainedString('TS_NATIVE_MODULE_ERROR');
const appleErrorMessage = appleRetainedString('Native module request failed.');

function appleRequireMain(): void {
  if (appleMainThread() !== 1) throw new Error('React Native Apple module requires the main thread');
}

function appleResolve(resolve: ptr, value: ptr): void {
  appleResolveBlock(mem.readUsize(resolve, 16), resolve, value);
}

function appleReject(reject: ptr): void {
  appleRejectBlock(mem.readUsize(reject, 16), reject, appleErrorCode, appleErrorMessage, 0);
}

function appleGetName(self: ptr, command: ptr): ptr { return appleModuleName; }
abi.c(appleGetName);
function appleNeedsMain(self: ptr, command: ptr): i32 { return 1; }
abi.c(appleNeedsMain);
function appleGetQueue(self: ptr, command: ptr): ptr { return appleLookup(-2, '_dispatch_main_q'); }
abi.c(appleGetQueue);
function appleGetInvokeInfo(self: ptr, command: ptr): ptr { return appleInvokeInfo; }
abi.c(appleGetInvokeInfo);

function appleInvoke(self: ptr, command: ptr, request: ptr, resolve: ptr, reject: ptr): void {
  try {
    appleRequireMain();
    const encodedRequest = appleText(request, appleSelector('UTF8String'));
    const encodedResponse = dispatch(encodedRequest);
    const response = appleString(
      appleClass('NSString'),
      appleSelector('stringWithUTF8String:'),
      encodedResponse,
    );
    if (mem.addr(response) === 0) throw new Error('Native module returned an invalid response');
    appleResolve(resolve, response);
  } catch (error) {
    console.error('Native module request failed', error);
    appleReject(reject);
  }
}
abi.c(appleInvoke);

export function registerAppleModule(name: string): void {
  appleRequireMain();
  appleModuleName = appleRetainedString(name);
  const cls = appleAllocate(appleClass('NSObject'), name, 0);
  if (mem.addr(cls) === 0) throw new Error('Could not allocate React Native module class');
  const meta = appleMeta(cls);
  const bridgeProtocol = appleProtocol('RCTBridgeModule');
  if (mem.addr(bridgeProtocol) === 0 || appleAddProtocol(cls, bridgeProtocol) !== 1) {
    throw new Error('React Native bridge protocol is unavailable');
  }
  if (appleAddMethod(meta, appleSelector('moduleName'), foreign.addressOf(appleGetName), '@@:') !== 1 ||
      appleAddMethod(meta, appleSelector('requiresMainQueueSetup'), foreign.addressOf(appleNeedsMain), 'B@:') !== 1 ||
      appleAddMethod(cls, appleSelector('methodQueue'), foreign.addressOf(appleGetQueue), '@@:') !== 1 ||
      appleAddMethod(meta, appleSelector('__rct_export__invoke'), foreign.addressOf(appleGetInvokeInfo), '^v@:') !== 1 ||
      appleAddMethod(cls, appleSelector('invoke:resolve:reject:'), foreign.addressOf(appleInvoke), 'v@:@@@') !== 1) {
    throw new Error('Could not register React Native module methods');
  }
  appleRegister(cls);
  const registerModule = appleLookup(-2, 'RCTRegisterModule');
  if (mem.addr(registerModule) === 0) throw new Error('React Native registration API unavailable');
  appleRegisterModule(registerModule, cls);
}

// CocoaPods loads the framework before RN enumerates native modules. The
// initializer performs the Objective-C runtime registration on the main thread.
linkFlag('-Wl,-init,_main');
registerAppleModule(${moduleName});
`;
}

function podspec(options: AppleModuleFilesOptions): string {
  const moduleName = JSON.stringify(options.moduleName);
  const library = JSON.stringify(options.library);
  return `Pod::Spec.new do |s|
  require 'json'
  module_root = File.expand_path('../..', __dir__)
  package = JSON.parse(File.read(File.join(module_root, 'package.json')))
  manifest = JSON.parse(File.read(File.join(module_root, 'ts-native.json')))
  apple_targets = manifest.fetch('platforms').select { |platform| ['ios', 'macos'].include?(platform) }
  raise 'ts-native.json must select ios and/or macos for this Apple podspec' if apple_targets.empty?
  build_command = ['bun', 'run', 'build', "--platform=#{apple_targets.join(',')}"]
  unless system(*build_command, chdir: module_root)
    raise 'ts-native Apple framework build failed while evaluating the CocoaPods spec'
  end
  pod_platforms = {}
  pod_platforms[:ios] = '15.1' if apple_targets.include?('ios')
  pod_platforms[:osx] = '12.0' if apple_targets.include?('macos')

  s.name = ${moduleName}
  s.module_name = ${library}
  s.version = package['version'] || '0.1.0'
  s.summary = package['description'] || '${options.moduleName} ts-native React Native module'
  # Local packages have no fabricated website; CocoaPods still requires a URL.
  s.homepage = package['homepage'] || "file://#{module_root}"
  s.license = package['license'] || { :type => 'UNLICENSED' }
  s.author = package['author'] || 'ts-native module author'
  s.source = { :path => '.' }
  s.platforms = pod_platforms
  s.vendored_frameworks = '.ts-native/artifacts/${options.moduleName}Core.xcframework'
  s.preserve_paths = '.ts-native/artifacts/${options.moduleName}Core.xcframework'
  s.dependency 'React-Core'
end
`;
}

/** Return the generated Apple entrypoint and the CocoaPods spec for iOS/macOS. */
export function appleModuleFiles(options: AppleModuleFilesOptions): Record<string, string> {
  const normalized = {
    moduleName: validateIdentifier(options.moduleName, 'moduleName'),
    library: validateIdentifier(options.library, 'library'),
    dispatchImport: validateImport(options.dispatchImport),
  };
  return {
    'apple/entry.ts': appleEntry(normalized),
    [`apple/${normalized.moduleName}.podspec`]: podspec(normalized),
  };
}
