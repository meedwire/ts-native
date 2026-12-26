import { existsSync, readdirSync, readFileSync } from "fs";
import { relative, resolve } from "path";
import { validateFeatureContractsOnDisk } from "./feature-contracts.ts";

interface Violation {
  file: string;
  rule: string;
  detail: string;
}

const ROOT = resolve(import.meta.dir, "..");
const EMITTER_DIR = resolve(ROOT, "packages/ts-native-compiler/src/llvm/emitter");
const EMIT_FACADE = resolve(ROOT, "packages/ts-native-compiler/src/llvm/emit.ts");
const COMPILER_SRC = resolve(ROOT, "packages/ts-native-compiler/src");
const EXPR_EMITTER = resolve(EMITTER_DIR, "expr.ts");
const EXCEPTIONS_EMITTER = resolve(EMITTER_DIR, "statements-exceptions.ts");
const FIXTURES_DIR = resolve(ROOT, "fixtures");
const AGENTS = resolve(ROOT, "AGENTS.md");
const AI_GUARDRAILS = resolve(
  ROOT,
  "documentation/governance/AI_GUARDRAILS.md",
);
const CONTRIBUTING = resolve(ROOT, "documentation/governance/CONTRIBUTING.md");
const MAINTENANCE_PROMPT = resolve(
  ROOT,
  "documentation/governance/MAINTENANCE_PROMPT_TEMPLATE.md",
);
const FEATURE_MATRIX_JSON = resolve(ROOT, "feature-matrix.json");
const NATIVE_TS_TYPES = resolve(ROOT, "packages/ts-native-types/index.d.ts");
const NATIVE_TS_API_DOC = resolve(
  ROOT,
  "documentation/reference/NATIVE_TS_API.md",
);
const COMPILER_SKILL = resolve(
  ROOT,
  "documentation/skills/compiler-maintainer/SKILL.md",
);
const EMITTER_README = resolve(EMITTER_DIR, "README.md");
const VALUE_TAGS_EMITTER = resolve(EMITTER_DIR, "value-tags.ts");
const EXPR_TS = resolve(EMITTER_DIR, "expr.ts");
const RUNTIME_CONSOLE_TS = resolve(EMITTER_DIR, "runtime-console.ts");
const FFI_TS = resolve(EMITTER_DIR, "ffi.ts");
const COMPILER_INDEX = resolve(COMPILER_SRC, "index.ts");
const FEATURE_CONTRACTS = resolve(ROOT, "packages/ts-native-compiler/src/features/contracts.ts");
const FEATURE_REGISTRY = resolve(ROOT, "packages/ts-native-compiler/src/features/registry.ts");
const TYPED_LAYOUT_PASS = resolve(
  ROOT,
  "packages/ts-native-compiler/src/optimizer/resolve-typed-layout-pass.ts",
);
const VAR_STRING_ALLOWLIST = new Set<string>([
  resolve(EMITTER_DIR, "context.ts"),
  resolve(EMITTER_DIR, "statements-core.ts"),
  resolve(EMITTER_DIR, "value-tags.ts"),
]);
const LOW_LEVEL_VALUE_HELPER_ALLOWLIST = new Set<string>([
  VALUE_TAGS_EMITTER,
  EXPR_TS,
  RUNTIME_CONSOLE_TS,
  // ffi.ts reusa UM scratch register para varias sondagens de tipo
  // (isNullishValue/isIntValue/isRefValue) na mesma sequencia, documentado
  // caso a caso como fix de over-subscription real do pool de 4 temps do
  // armv7 (ex.: cleanup lia lixo e chamava free(lixo) em
  // __ntsc_ffi___tel_mmap; nome de __system_property_get chegava nulo no
  // P2). emitNullishFlagFromValue sempre aloca um temp NOVO e nao pode
  // escrever num registrador ja alocado pelo chamador — trocar destruiria
  // exatamente essa otimizacao e arrisca reintroduzir os mesmos crashes.
  FFI_TS,
]);

function toPosix(path: string): string {
  return path.replaceAll("\\", "/");
}

function listEmitterTsFiles(): string[] {
  const files: string[] = [];
  if (!existsSync(EMITTER_DIR)) return files;
  for (const entry of readdirSync(EMITTER_DIR, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".ts")) {
      files.push(resolve(EMITTER_DIR, entry.name));
    }
  }
  return files.sort();
}

function listTsFilesRecursive(dir: string): string[] {
  const files: string[] = [];
  if (!existsSync(dir)) return files;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = resolve(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (entry.isFile() && entry.name.endsWith(".ts")) {
        files.push(full);
      }
    }
  }
  return files.sort();
}

function mustExist(path: string, rule: string, detail: string, out: Violation[]): void {
  if (!existsSync(path)) {
    out.push({ file: path, rule, detail });
  }
}

function check(): Violation[] {
  const violations: Violation[] = [];
  mustExist(AGENTS, "required-doc", "Arquivo AGENTS.md é obrigatório", violations);
  mustExist(
    AI_GUARDRAILS,
    "required-doc",
    "Arquivo documentation/governance/AI_GUARDRAILS.md é obrigatório",
    violations,
  );
  mustExist(
    CONTRIBUTING,
    "required-doc",
    "Arquivo documentation/governance/CONTRIBUTING.md é obrigatório",
    violations,
  );
  mustExist(
    MAINTENANCE_PROMPT,
    "required-doc",
    "Arquivo documentation/governance/MAINTENANCE_PROMPT_TEMPLATE.md é obrigatório",
    violations,
  );
  mustExist(
    FEATURE_MATRIX_JSON,
    "required-doc",
    "Arquivo feature-matrix.json é obrigatório",
    violations,
  );
  mustExist(
    NATIVE_TS_TYPES,
    "required-doc",
    "Arquivo packages/ts-native-types/index.d.ts é obrigatório",
    violations,
  );
  mustExist(
    NATIVE_TS_API_DOC,
    "required-doc",
    "Arquivo documentation/reference/NATIVE_TS_API.md é obrigatório",
    violations,
  );
  mustExist(
    COMPILER_SKILL,
    "required-doc",
    "Skill local do compilador é obrigatório em documentation/skills/compiler-maintainer/SKILL.md",
    violations,
  );
  mustExist(
    EMITTER_README,
    "required-doc",
    "Arquivo packages/ts-native-compiler/src/llvm/emitter/README.md é obrigatório",
    violations,
  );
  mustExist(
    FEATURE_CONTRACTS,
    "required-feature-contract",
    "Contrato canônico de feature module é obrigatório (packages/ts-native-compiler/src/features/contracts.ts)",
    violations,
  );
  mustExist(
    FEATURE_REGISTRY,
    "required-feature-registry",
    "Registry canônico de features é obrigatório (packages/ts-native-compiler/src/features/registry.ts)",
    violations,
  );
  mustExist(
    TYPED_LAYOUT_PASS,
    "required-pass",
    "Pass canônico de layout tipado é obrigatório (resolve-typed-layout-pass.ts)",
    violations,
  );

  violations.push(...validateFeatureContractsOnDisk(ROOT));

  if (existsSync(FEATURE_MATRIX_JSON)) {
    try {
      const raw = readFileSync(FEATURE_MATRIX_JSON, "utf8");
      const parsed = JSON.parse(raw) as {
        features?: Array<{
          id?: string;
          assertions?: { asmExcludes?: string[] };
        }>;
      };
      const mapGuard = parsed.features?.find(
        (feature) => feature.id === "native_map_canonical_compile",
      );
      if (!mapGuard) {
        violations.push({
          file: FEATURE_MATRIX_JSON,
          rule: "native-map-canonical-guardrail",
          detail:
            "feature-matrix deve incluir `native_map_canonical_compile` para impedir regressão de lookup dinâmico no caminho canônico de native:map",
        });
      } else {
        const asmExcludes = mapGuard.assertions?.asmExcludes ?? [];
        if (!asmExcludes.includes("_ntsc_get_index")) {
          violations.push({
            file: FEATURE_MATRIX_JSON,
            rule: "native-map-canonical-guardrail",
            detail:
              "`native_map_canonical_compile` deve excluir `_ntsc_get_index` (lookup dinâmico por índice)",
          });
        }
      }

      const setGuard = parsed.features?.find(
        (feature) => feature.id === "native_set_canonical_compile",
      );
      if (!setGuard) {
        violations.push({
          file: FEATURE_MATRIX_JSON,
          rule: "native-set-canonical-guardrail",
          detail:
            "feature-matrix deve incluir `native_set_canonical_compile` para impedir regressão de lookup dinâmico no caminho canônico de native:set",
        });
      } else {
        const asmExcludes = setGuard.assertions?.asmExcludes ?? [];
        if (!asmExcludes.includes("_ntsc_get_index")) {
          violations.push({
            file: FEATURE_MATRIX_JSON,
            rule: "native-set-canonical-guardrail",
            detail:
              "`native_set_canonical_compile` deve excluir `_ntsc_get_index` (lookup dinâmico por índice)",
          });
        }
        if (!asmExcludes.includes("_ntsc_get_property")) {
          violations.push({
            file: FEATURE_MATRIX_JSON,
            rule: "native-set-canonical-guardrail",
            detail:
              "`native_set_canonical_compile` deve excluir `_ntsc_get_property` (lookup dinâmico por propriedade)",
          });
        }
      }

      const stringGuard = parsed.features?.find(
        (feature) => feature.id === "native_string_canonical_compile",
      );
      if (!stringGuard) {
        violations.push({
          file: FEATURE_MATRIX_JSON,
          rule: "native-string-canonical-guardrail",
          detail:
            "feature-matrix deve incluir `native_string_canonical_compile` para impedir regressão de lookup dinâmico no caminho canônico de native:string",
        });
      } else {
        const asmExcludes = stringGuard.assertions?.asmExcludes ?? [];
        if (!asmExcludes.includes("_ntsc_get_index")) {
          violations.push({
            file: FEATURE_MATRIX_JSON,
            rule: "native-string-canonical-guardrail",
            detail:
              "`native_string_canonical_compile` deve excluir `_ntsc_get_index` (lookup dinâmico por índice)",
          });
        }
        if (!asmExcludes.includes("_ntsc_get_property")) {
          violations.push({
            file: FEATURE_MATRIX_JSON,
            rule: "native-string-canonical-guardrail",
            detail:
              "`native_string_canonical_compile` deve excluir `_ntsc_get_property` (lookup dinâmico por propriedade)",
          });
        }
      }

      const jsonGuard = parsed.features?.find(
        (feature) => feature.id === "native_json_stringify_typed_layout",
      );
      if (!jsonGuard) {
        violations.push({
          file: FEATURE_MATRIX_JSON,
          rule: "native-json-canonical-guardrail",
          detail:
            "feature-matrix deve incluir `native_json_stringify_typed_layout` para impedir regressão de lookup dinâmico no caminho canônico de native:json",
        });
      } else {
        const asmExcludes = jsonGuard.assertions?.asmExcludes ?? [];
        if (!asmExcludes.includes("_ntsc_get_index")) {
          violations.push({
            file: FEATURE_MATRIX_JSON,
            rule: "native-json-canonical-guardrail",
            detail:
              "`native_json_stringify_typed_layout` deve excluir `_ntsc_get_index` (lookup dinâmico por índice)",
          });
        }
        if (!asmExcludes.includes("_ntsc_get_property")) {
          violations.push({
            file: FEATURE_MATRIX_JSON,
            rule: "native-json-canonical-guardrail",
            detail:
              "`native_json_stringify_typed_layout` deve excluir `_ntsc_get_property` (lookup dinâmico por propriedade)",
          });
        }
      }
    } catch {
      violations.push({
        file: FEATURE_MATRIX_JSON,
        rule: "feature-matrix-json-invalid",
        detail: "feature-matrix.json inválido (não foi possível parsear JSON)",
      });
    }
  }

  if (existsSync(FEATURE_REGISTRY)) {
    const content = readFileSync(FEATURE_REGISTRY, "utf8");
    const requiredFeatureExports = [
      "nativeTestFeature",
      "nativePerformanceFeature",
      "nativeMapFeature",
      "nativeSetFeature",
      "nativeTimeFeature",
      "nativeStringFeature",
      "nativeJsonFeature",
      "nativeTsFeature",
      "nativeConsoleFeature",
      "nativeObjectsFeature",
      "nativeAsyncFeature",
    ];
    for (const featureName of requiredFeatureExports) {
      if (!content.includes(featureName)) {
        violations.push({
          file: FEATURE_REGISTRY,
          rule: "feature-registry-required-features",
          detail: `registry deve registrar ${featureName} no conjunto canônico de features nativas`,
        });
      }
    }
  }

  if (existsSync(COMPILER_INDEX)) {
    const content = readFileSync(COMPILER_INDEX, "utf8");
    if (!content.includes("featureRegistry")) {
      violations.push({
        file: COMPILER_INDEX,
        rule: "compiler-index-must-use-feature-registry",
        detail:
          "packages/ts-native-compiler/src/index.ts deve orquestrar features via featureRegistry",
      });
    }
    if (/\bstate\.feature\.id\s*===/.test(content)) {
      violations.push({
        file: COMPILER_INDEX,
        rule: "compiler-index-no-feature-id-branch",
        detail:
          "packages/ts-native-compiler/src/index.ts não deve ramificar por state.feature.id; delegue decisões aos hooks de FeatureModule",
      });
    }
  }

  if (existsSync(NATIVE_TS_TYPES)) {
    const content = readFileSync(NATIVE_TS_TYPES, "utf8");
    if (!content.includes('declare module "native:ts"')) {
      violations.push({
        file: NATIVE_TS_TYPES,
        rule: "native-ts-module-contract",
        detail:
          "packages/ts-native-types/index.d.ts deve declarar o módulo canônico `native:ts`",
      });
    }
  }

  if (existsSync(FEATURE_MATRIX_JSON)) {
    const raw = readFileSync(FEATURE_MATRIX_JSON, "utf8");
    if (!raw.includes('"id": "native_ts_intrinsics_contract"')) {
      violations.push({
        file: FEATURE_MATRIX_JSON,
        rule: "native-ts-matrix-contract",
        detail:
          "feature-matrix.json deve incluir `native_ts_intrinsics_contract` para validar o catálogo público de intrínsecos",
      });
    }
  }

  if (existsSync(FEATURE_CONTRACTS)) {
    const content = readFileSync(FEATURE_CONTRACTS, "utf8");
    const requiredHooks = [
      "collectRuntimeCapabilities(",
      "runtimeCapabilitiesFromManifest(",
      "validatePrerequisites?",
      "runtimeModules(",
    ];
    for (const hook of requiredHooks) {
      if (!content.includes(hook)) {
        violations.push({
          file: FEATURE_CONTRACTS,
          rule: "feature-contract-required-hooks",
          detail: `FeatureModule deve declarar hook obrigatório: ${hook}`,
        });
      }
    }
  }

  for (const file of listEmitterTsFiles()) {
    const content = readFileSync(file, "utf8");
    if (
      !content.includes(
        "See `./README.md` for maintenance contracts and parity rules.",
      )
    ) {
      violations.push({
        file,
        rule: "emitter-header-reference",
        detail:
          "Arquivo de emitter deve referenciar o guia interno (`./README.md`) no cabeçalho",
      });
    }
  }

  if (existsSync(EMIT_FACADE)) {
    const facade = readFileSync(EMIT_FACADE, "utf8");
    const lines = facade.split("\n").length;
    if (lines > 30) {
      violations.push({
        file: EMIT_FACADE,
        rule: "emit-facade-size",
        detail: "emit.ts deve ser fachada enxuta (<= 30 linhas)",
      });
    }
    if (!facade.includes('export type { EmitOptions } from "./emitter/program.ts";')) {
      violations.push({
        file: EMIT_FACADE,
        rule: "emit-facade-export-type",
        detail: "emit.ts deve reexportar EmitOptions de ./emitter/program.ts",
      });
    }
    if (
      !facade.includes(
        'export { emitProgram, emitAssembly, emitLlvmIr } from "./emitter/program.ts";',
      )
    ) {
      violations.push({
        file: EMIT_FACADE,
        rule: "emit-facade-export-api",
        detail:
          "emit.ts deve reexportar emitProgram/emitAssembly/emitLlvmIr de ./emitter/program.ts",
      });
    }
    if (/\bfunction\s+emitProgram\b/.test(facade) || facade.includes("build(")) {
      violations.push({
        file: EMIT_FACADE,
        rule: "emit-facade-no-domain-logic",
        detail: "emit.ts não deve conter implementação de domínio",
      });
    }
  }

  const compilerFiles = listTsFilesRecursive(COMPILER_SRC);
  for (const file of compilerFiles) {
    const content = readFileSync(file, "utf8");
    if (content.includes("buildRuntimeSource(")) {
      violations.push({
        file,
        rule: "feature-runtime-no-build-runtime-source",
        detail:
          "Contrato novo de feature exige runtimeModules(); buildRuntimeSource() não pode reaparecer",
      });
    }
    if (content.includes(".emitRaw(")) {
      violations.push({
        file,
        rule: "compiler-no-emitraw",
        detail:
          "Uso de emitRaw é proibido no compiler; concentre variação de arquitetura no ts-native-asm",
      });
    }
  }

  const valueSentinelPattern =
    /(^|[^.\w])value\s*(?:==|===|!=|!==)\s*0\b|\b0\s*(?:==|===|!=|!==)\s*value($|[^\w])/m;
  for (const file of compilerFiles) {
    // A feature's runtime is typed TypeScript, compiled like any program: a `value` there is a number, not a tagged word.
    if (file.includes("/runtime/")) continue;
    const content = readFileSync(file, "utf8");
    if (valueSentinelPattern.test(content)) {
      violations.push({
        file,
        rule: "value-core-no-zero-sentinel",
        detail:
          "Semântica de Value Core não permite sentinela `value == 0` para decisão de nullish/truthy; use helpers canônicos",
      });
    }
  }

  const externalFeatureFiles = listTsFilesRecursive(resolve(ROOT, "packages"));
  for (const file of externalFeatureFiles) {
    if (!file.includes("/packages/native-")) continue;
    const content = readFileSync(file, "utf8");
    if (/\b__ntsc_[A-Za-z0-9_]+_native\b/.test(content)) {
      violations.push({
        file,
        rule: "external-feature-no-core-intrinsic-bypass",
        detail:
          "Feature externa deve importar APIs públicas de native:*; não chame __ntsc_*_native diretamente",
      });
    }
  }

  const varStringStateRe =
    /\bvarStringData\b|\bvarStringKnownLength\b|\bvarStringFromPtrBySlot\b/;
  for (const file of compilerFiles) {
    if (VAR_STRING_ALLOWLIST.has(file)) continue;
    const content = readFileSync(file, "utf8");
    if (varStringStateRe.test(content)) {
      violations.push({
        file,
        rule: "value-core-varstring-allowlist",
        detail:
          "Caches legados de string (`varString*`) só podem existir em arquivos de hint permitidos (context.ts, statements-core.ts, value-tags.ts)",
      });
    }
  }

  const legacyHeapHintRe =
    /\bobjectLiteralBySlot\b|\barrayElementsBySlot\b|\bfunctionParamObjectLiteralHints\b/;
  for (const file of compilerFiles) {
    const content = readFileSync(file, "utf8");
    if (legacyHeapHintRe.test(content)) {
      violations.push({
        file,
        rule: "runtime-core-no-legacy-hints",
        detail:
          "Nomes legacy de shape/array hints não podem reaparecer fora do contrato canônico (`shapeHintBySlot`, `arrayLiteralHintBySlot`, `functionParamShapeHints`)",
      });
    }
  }

  const manualHeapFiles = [EXPR_EMITTER, EXCEPTIONS_EMITTER];
  const directMallocRe = /\bcall\(["']malloc["']\)/;
  const directHeaderStoreRe =
    /\bstoreToReg\([^,\n]+,\s*(?:0|8|16|24|32|40)\s*,/;
  for (const file of manualHeapFiles) {
    if (!existsSync(file)) continue;
    const content = readFileSync(file, "utf8");
    if (directMallocRe.test(content) || directHeaderStoreRe.test(content)) {
      violations.push({
        file,
        rule: "runtime-core-no-manual-heap-layout",
        detail:
          "expr.ts e statements-exceptions.ts não podem montar layout manual de heap; use runtime-core.ts e AssemblyBuilder tipado",
      });
    }
  }

  const archComparisonRe =
    /\bctx\.arch\b|===\s*["']x86_64["']|===\s*["']arm64["']/;
  for (const file of listEmitterTsFiles()) {
    const content = readFileSync(file, "utf8");
    if (archComparisonRe.test(content)) {
      violations.push({
        file,
        rule: "emitter-no-arch-branch",
        detail:
          "Emitter não deve comparar arquitetura diretamente; use API tipada do ts-native-asm",
      });
    }
  }

  const lowLevelValueHelpersRe = /\.emitTruthyValueFlag\(|\.isNullishValue\(/;
  for (const file of listEmitterTsFiles()) {
    if (LOW_LEVEL_VALUE_HELPER_ALLOWLIST.has(file)) continue;
    const content = readFileSync(file, "utf8");
    if (lowLevelValueHelpersRe.test(content)) {
      violations.push({
        file,
        rule: "value-core-canonical-helper-bypass",
        detail:
          "Bypass de helpers canônicos é proibido; use emitTruthyFlag/emitNullishFlag (ou rota allowlist explícita)",
      });
    }
  }

  if (existsSync(EXPR_TS)) {
    const content = readFileSync(EXPR_TS, "utf8");
    if (!content.includes('case "LoadField"')) {
      violations.push({
        file: EXPR_TS,
        rule: "typed-layout-loadfield-required",
        detail:
          "expr.ts deve implementar emissão canônica para IR `LoadField` no caminho TS Native Strong",
      });
    }
    if (!content.includes('case "StoreField"')) {
      violations.push({
        file: EXPR_TS,
        rule: "typed-layout-storefield-required",
        detail:
          "expr.ts deve implementar emissão canônica para IR `StoreField` no caminho TS Native Strong",
      });
    }
  }

  if (existsSync(CONTRIBUTING)) {
    const content = readFileSync(CONTRIBUTING, "utf8");
    if (!content.includes("check:ai")) {
      violations.push({
        file: CONTRIBUTING,
        rule: "contributing-check-ai",
        detail:
          "documentation/governance/CONTRIBUTING.md deve incluir check:ai no checklist",
      });
    }
  }

  if (existsSync(MAINTENANCE_PROMPT)) {
    const content = readFileSync(MAINTENANCE_PROMPT, "utf8");
    if (!content.includes("check:ai")) {
      violations.push({
        file: MAINTENANCE_PROMPT,
        rule: "maintenance-template-check-ai",
        detail:
          "documentation/governance/MAINTENANCE_PROMPT_TEMPLATE.md deve incluir check:ai",
      });
    }
  }

  if (existsSync(AGENTS)) {
    const content = readFileSync(AGENTS, "utf8");
    if (!content.includes("documentation/skills/compiler-maintainer/SKILL.md")) {
      violations.push({
        file: AGENTS,
        rule: "agents-skill-reference",
        detail: "AGENTS.md deve referenciar o skill local do compilador",
      });
    }
  }

  const testConsumerFiles = listTsFilesRecursive(FIXTURES_DIR);
  const legacyTestImportRe = /from\s+["'][^"']*packages\/test(?:\/index\.ts)?["']/;
  for (const file of testConsumerFiles) {
    const content = readFileSync(file, "utf8");
    if (legacyTestImportRe.test(content)) {
      violations.push({
        file,
        rule: "native-test-canonical-import",
        detail:
          "Fixtures devem usar native:test como API canônica (evitar import de packages/test)",
      });
    }
  }

  return violations;
}

function main(): void {
  const violations = check();
  if (violations.length === 0) {
    console.log("[check-guardrails] OK: regras de governança atendidas");
    return;
  }

  console.error(`[check-guardrails] ${violations.length} violação(ões) encontrada(s):`);
  for (const v of violations) {
    console.error(
      `- ${toPosix(relative(ROOT, v.file))} :: ${v.rule} :: ${v.detail}`,
    );
  }
  process.exit(1);
}

main();
