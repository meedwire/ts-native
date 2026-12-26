/**
 * Contrato declarativo da ponte Android para um modulo ts-native consumido por
 * React Native.
 *
 * O contrato nao conhece Java, JNI exports ou C++ de implementacao. O kit usa
 * os metadados para gerar um Cxx TurboModule e o modulo so precisa exportar
 * funcoes C ABI com os nomes derivados da biblioteca.
 */

export type AndroidBindingParameterType = 'string' | 'double';
export type AndroidBindingResultType = 'boolean' | 'string';

export interface AndroidBindingParameterSpec {
  name: string;
  type: AndroidBindingParameterType;
}

export interface AndroidBindingMethodSpec {
  name: string;
  parameters: AndroidBindingParameterSpec[];
  result: AndroidBindingResultType;
}

export interface AndroidBindingMethod {
  name: string;
  parameters: AndroidBindingParameterSpec[];
  result: AndroidBindingResultType;
  nativeSymbol: string;
}

export interface AndroidBinding {
  moduleName: string;
  /** Nome da biblioteca Android sem `lib`/`.so`. */
  library: string;
  methods: AndroidBindingMethod[];
}

export interface AndroidBindingOptions {
  /** Nome exposto pelo TurboModuleRegistry. */
  name: string;
  /** Nome da biblioteca nativa sem o prefixo `lib` e o sufixo `.so`. */
  library: string;
  /** Superficie cross-module; o kit deriva a ponte C++ e a ABI C. */
  methods: AndroidBindingMethodSpec[];
}

function identifier(value: string, field: string): string {
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(value)) {
    throw new Error(`Identificador Android invalido em ${field}: ${value}`);
  }
  return value;
}

function libraryName(value: string): string {
  if (!/^[A-Za-z0-9_]+$/.test(value)) {
    throw new Error(`Nome de biblioteca Android invalido: ${value}`);
  }
  return value;
}

export function defineAndroidBinding(options: AndroidBindingOptions): AndroidBinding {
  const moduleName = identifier(options.name, 'name');
  const library = libraryName(options.library);
  return {
    moduleName,
    library,
    methods: options.methods.map((method) => ({
      name: identifier(method.name, `methods.${method.name}`),
      parameters: method.parameters.map((parameter) => ({
        name: identifier(parameter.name, `methods.${method.name}.parameters`),
        type: parameter.type,
      })),
      result: method.result,
      nativeSymbol: `${library}_${method.name}`,
    })),
  };
}

function cppString(value: string): string {
  return JSON.stringify(value);
}

function cppParameterType(type: AndroidBindingParameterType): string {
  return type === 'double' ? 'double' : 'const char*';
}

function cppMethodArguments(method: AndroidBindingMethod): string {
  const args = ['void* env', 'void* context'];
  for (const parameter of method.parameters) {
    args.push(`${cppParameterType(parameter.type)} ${parameter.name}`);
    if (parameter.type === 'string') args.push(`int32_t ${parameter.name}Length`);
  }
  if (method.result === 'string') args.push('char* output', 'int32_t outputLength');
  return args.join(', ');
}

function methodFunctionName(method: AndroidBindingMethod): string {
  return `invoke${method.name.charAt(0).toUpperCase()}${method.name.slice(1)}`;
}

function methodDeclaration(method: AndroidBindingMethod): string {
  return `  static jsi::Value ${methodFunctionName(method)}(jsi::Runtime& runtime, TurboModule& module, const jsi::Value* args, size_t count);`;
}

function rawDeclaration(method: AndroidBindingMethod): string {
  return `int32_t ${method.nativeSymbol}(${cppMethodArguments(method)});`;
}

function methodArgumentValidation(method: AndroidBindingMethod): string[] {
  const lines: string[] = [
    `  if (count != ${method.parameters.length}) {`,
    `    throw jsi::JSError(runtime, ${cppString(`${method.name}: quantidade de argumentos invalida`)});`,
    '  }',
  ];
  method.parameters.forEach((parameter, index) => {
    const expected = parameter.type === 'double' ? 'number' : 'string';
    lines.push(
      `  if (!args[${index}].is${expected.charAt(0).toUpperCase()}${expected.slice(1)}()) {`,
      `    throw jsi::JSError(runtime, ${cppString(`${method.name}: tipo de argumento invalido`)});`,
      '  }',
    );
  });
  return lines;
}

function methodLocalDeclarations(method: AndroidBindingMethod): string[] {
  const lines: string[] = [];
  method.parameters.forEach((parameter, index) => {
    if (parameter.type === 'double') {
      lines.push(`  const double ${parameter.name} = args[${index}].asNumber();`);
    } else {
      lines.push(`  const std::string ${parameter.name} = args[${index}].asString(runtime).utf8(runtime);`);
    }
  });
  return lines;
}

function rawCallArguments(method: AndroidBindingMethod): string {
  const args = ['env', 'context'];
  for (const parameter of method.parameters) {
    args.push(parameter.type === 'double' ? parameter.name : `${parameter.name}.c_str()`);
    if (parameter.type === 'string') args.push(`${parameter.name}.size()`);
  }
  if (method.result === 'string') args.push('output.data()', 'static_cast<int32_t>(output.size())');
  return args.join(', ');
}

function resultType(method: AndroidBindingMethod): string {
  return method.result === 'string' ? 'std::string' : 'bool';
}

function resultResolve(method: AndroidBindingMethod): string {
  return method.result === 'string'
    ? 'promise.resolve(std::string(output.data()));'
    : 'promise.resolve(true);';
}

export function androidBindingCxxHeader(binding: AndroidBinding): string {
  return `#pragma once

#include <cstddef>
#include <memory>

#include <ReactCommon/CallInvoker.h>
#include <ReactCommon/JavaTurboModule.h>
#include <ReactCommon/TurboModule.h>
#include <jsi/jsi.h>

namespace facebook::react {

class ${binding.moduleName} final : public TurboModule {
 public:
  static constexpr auto kModuleName = ${cppString(binding.moduleName)};

  explicit ${binding.moduleName}(const std::shared_ptr<CallInvoker>& jsInvoker);

 private:
${binding.methods.map(methodDeclaration).join('\n')}
};

// RN 0.88 emits this C++ compatibility probe for every dependency with a
// libraryName. JavaTurboModule is only the type used by RN's generated C++
// callback; this module returns nullptr and is created by the Cxx provider
// below. No Java package, class, or object is involved.
std::shared_ptr<TurboModule> ${binding.moduleName}_ModuleProvider(
    const std::string& moduleName,
    const JavaTurboModule::InitParams& params);

} // namespace facebook::react
`;
}

export function androidBindingCxxSource(binding: AndroidBinding): string {
  const methods = binding.methods.map((method) => {
    const lines = [
      `jsi::Value ${binding.moduleName}::${methodFunctionName(method)}(jsi::Runtime& runtime, TurboModule& base, const jsi::Value* args, size_t count) {`,
      `  auto& module = static_cast<${binding.moduleName}&>(base);`,
      `  AsyncPromise<${resultType(method)}> promise(runtime, module.jsInvoker_);`,
      ...methodArgumentValidation(method),
      ...methodLocalDeclarations(method),
      '  JNIEnv* env = jni::Environment::current();',
      '  jobject context = currentApplication(env);',
      '  if (context == nullptr) {',
      `    promise.reject(Error(${cppString('Native authentication context unavailable')}));`,
      '    return promise.get(runtime);',
      '  }',
    ];
    if (method.result === 'string') {
      lines.push('  std::array<char, 32> output{};');
    }
    lines.push(
      `  const int32_t status = ${method.nativeSymbol}(${rawCallArguments(method)});`,
      '  env->DeleteLocalRef(context);',
      '  if (status != 0) {',
      `    promise.reject(Error(${cppString('Nao foi possivel concluir a operacao nativa')}));`,
      '  } else {',
      `    ${resultResolve(method)}`,
      '  }',
      '  return promise.get(runtime);',
      '}',
      '',
    );
    return lines.join('\n');
  }).join('\n');

  const mapEntries = binding.methods.map((method) =>
    `  methodMap_.emplace(${cppString(method.name)}, MethodMetadata{${method.parameters.length}, &${binding.moduleName}::${methodFunctionName(method)}});`,
  ).join('\n');

  return `#include "${binding.moduleName}.h"

#include <array>
#include <cstdint>
#include <string>

#include <fbjni/fbjni.h>
#include <jni.h>
#include <react/bridging/Bridging.h>
#include <react/bridging/Error.h>
#include <react/bridging/Promise.h>

extern "C" {
${binding.methods.map((method) => `  ${rawDeclaration(method)}`).join('\n')}
}

namespace facebook::react {
namespace {

void clearJniException(JNIEnv* env) {
  if (env != nullptr && env->ExceptionCheck()) env->ExceptionClear();
}

jobject currentApplication(JNIEnv* env) {
  if (env == nullptr) return nullptr;
  jclass activityThread = env->FindClass("android/app/ActivityThread");
  if (activityThread == nullptr || env->ExceptionCheck()) {
    clearJniException(env);
    if (activityThread != nullptr) env->DeleteLocalRef(activityThread);
    return nullptr;
  }
  jmethodID current = env->GetStaticMethodID(
      activityThread,
      "currentApplication",
      "()Landroid/app/Application;");
  if (current == nullptr || env->ExceptionCheck()) {
    clearJniException(env);
    env->DeleteLocalRef(activityThread);
    return nullptr;
  }
  jobject application = env->CallStaticObjectMethod(activityThread, current);
  if (env->ExceptionCheck()) {
    clearJniException(env);
    application = nullptr;
  }
  env->DeleteLocalRef(activityThread);
  return application;
}

} // namespace

${methods}
${binding.moduleName}::${binding.moduleName}(const std::shared_ptr<CallInvoker>& jsInvoker)
    : TurboModule(kModuleName, jsInvoker) {
${mapEntries}
}

std::shared_ptr<TurboModule> ${binding.moduleName}_ModuleProvider(
    const std::string&,
    const JavaTurboModule::InitParams&) {
  return nullptr;
}

} // namespace facebook::react
`;
}

export interface AndroidCxxModuleOptions {
  /** Assembly emitted by ts-native and included directly in the Cxx target. */
  assembly: string;
  /** Libraries from the ts-native link manifest, e.g. `-lm` and `-llog`. */
  linkRequirements: string[];
}

function cmakeLibraryName(requirement: string): string | null {
  return requirement.startsWith('-l') && requirement.length > 2
    ? requirement.slice(2)
    : null;
}

export function androidBindingCxxCmake(
  binding: AndroidBinding,
  options: AndroidCxxModuleOptions,
): string {
  const libraries = options.linkRequirements
    .map(cmakeLibraryName)
    .filter((value): value is string => value !== null);
  const linked = [
    'ReactAndroid::reactnative',
    'ReactAndroid::jsi',
    'fbjni::fbjni',
    ...libraries,
  ];
  return `cmake_minimum_required(VERSION 3.13)
set(CMAKE_VERBOSE_MAKEFILE ON)
set(REACTNATIVE_MERGED_SO true)

enable_language(ASM)

set(NTSC_MODULE_ROOT "\${CMAKE_CURRENT_SOURCE_DIR}/../..")
set(NTSC_TS_ASSEMBLY "\${NTSC_MODULE_ROOT}/${options.assembly.replaceAll('\\\\', '/')}")

add_library(${binding.library}_cxx SHARED
  "\${CMAKE_CURRENT_SOURCE_DIR}/${binding.moduleName}.cpp"
  "\${NTSC_TS_ASSEMBLY}"
)

set_source_files_properties(
  "\${NTSC_TS_ASSEMBLY}"
  PROPERTIES COMPILE_OPTIONS "-Wno-unused-command-line-argument"
)

target_include_directories(${binding.library}_cxx PUBLIC "\${CMAKE_CURRENT_SOURCE_DIR}")
target_link_libraries(${binding.library}_cxx
  ${linked.join('\n  ')}
)

if(ReactAndroid_VERSION_MINOR GREATER_EQUAL 80)
  target_compile_reactnative_options(${binding.library}_cxx PRIVATE)
else()
  target_compile_options(${binding.library}_cxx PRIVATE -fexceptions -frtti -std=c++20)
endif()

target_include_directories(\${CMAKE_PROJECT_NAME} PUBLIC "\${CMAKE_CURRENT_SOURCE_DIR}")
`;
}

export interface AndroidCxxModuleArtifacts {
  header: string;
  source: string;
  cmake: string;
}

export function androidBindingCxxArtifacts(
  binding: AndroidBinding,
  options: AndroidCxxModuleOptions,
): AndroidCxxModuleArtifacts {
  return {
    header: androidBindingCxxHeader(binding),
    source: androidBindingCxxSource(binding),
    cmake: androidBindingCxxCmake(binding, options),
  };
}
