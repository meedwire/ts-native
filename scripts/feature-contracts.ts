import { existsSync, readdirSync, readFileSync } from "fs";
import { posix, resolve } from "path";

export interface Violation {
  file: string;
  rule: string;
  detail: string;
}

export type FeatureCapabilityContract =
  | { mode: "manifest-key"; key: string }
  | { mode: "none" };

export interface FeatureContract {
  id: string;
  slug: string;
  registrySymbol: string;
  requiresFeatures: string[];
  runtimeEntries: string[];
  capability: FeatureCapabilityContract;
  docs: string[];
  fixtures: string[];
  matrixIds: string[];
  tests: string[];
}

export interface RuntimeManifestKeys {
  interfaceKeys: Set<string>;
  factoryKeys: Set<string>;
}

export interface FeatureContractValidationState {
  contracts: FeatureContract[];
  featureIndexSlugs: string[];
  registrySymbols: string[];
  matrixFixtureById: Map<string, string>;
  manifestKeys: RuntimeManifestKeys;
  pathExists: (repoRelativePath: string) => boolean;
}

export const FEATURE_REGISTRY_BASE_IDS = [
  "native:test",
  "native:performance",
  "native:map",
  "native:set",
  "native:time",
  "native:string",
  "native:json",
  "native:ts",
  "native:console",
  "native:objects",
  "native:ffi",
  "native:threads",
  "native:timers",
  "native:async",
] as const;

const FEATURES_DIR_REL = "packages/ts-native-compiler/src/features";
const FEATURE_REGISTRY_REL = "packages/ts-native-compiler/src/features/registry.ts";
const FEATURE_MATRIX_REL = "feature-matrix.json";
const CAPABILITY_TYPES_REL = "packages/ts-native-compiler/src/runtime/capability-types.ts";

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((entry) => isNonEmptyString(entry))
  );
}

export function collectFeatureIndexSlugs(root: string): string[] {
  const featuresDir = resolve(root, FEATURES_DIR_REL);
  if (!existsSync(featuresDir)) return [];

  const slugs: string[] = [];
  for (const entry of readdirSync(featuresDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const slug = entry.name;
    const indexPath = resolve(featuresDir, slug, "index.ts");
    if (existsSync(indexPath)) {
      slugs.push(slug);
    }
  }
  return slugs.sort();
}

function parseFeatureContractFile(file: string): {
  contract: FeatureContract | null;
  violations: Violation[];
} {
  const violations: Violation[] = [];
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    return {
      contract: null,
      violations: [
        {
          file,
          rule: "feature-contract-read",
          detail: "Não foi possível ler feature.contract.json",
        },
      ],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      contract: null,
      violations: [
        {
          file,
          rule: "feature-contract-json",
          detail: "feature.contract.json inválido (JSON)",
        },
      ],
    };
  }

  if (!parsed || typeof parsed !== "object") {
    return {
      contract: null,
      violations: [
        {
          file,
          rule: "feature-contract-shape",
          detail: "feature.contract.json deve ser objeto",
        },
      ],
    };
  }

  const data = parsed as Record<string, unknown>;
  const contract: Partial<FeatureContract> = {};

  if (!isNonEmptyString(data.id)) {
    violations.push({
      file,
      rule: "feature-contract-id",
      detail: "Campo obrigatório `id` inválido",
    });
  } else {
    contract.id = data.id;
  }

  if (!isNonEmptyString(data.slug)) {
    violations.push({
      file,
      rule: "feature-contract-slug",
      detail: "Campo obrigatório `slug` inválido",
    });
  } else {
    contract.slug = data.slug;
  }

  if (!isNonEmptyString(data.registrySymbol)) {
    violations.push({
      file,
      rule: "feature-contract-registry-symbol",
      detail: "Campo obrigatório `registrySymbol` inválido",
    });
  } else {
    contract.registrySymbol = data.registrySymbol;
  }

  if (!Array.isArray(data.requiresFeatures) || !data.requiresFeatures.every(isNonEmptyString)) {
    violations.push({
      file,
      rule: "feature-contract-requires-features",
      detail: "Campo obrigatório `requiresFeatures` deve ser string[]",
    });
  } else {
    contract.requiresFeatures = data.requiresFeatures;
  }

  if (!Array.isArray(data.runtimeEntries) || !data.runtimeEntries.every(isNonEmptyString)) {
    violations.push({
      file,
      rule: "feature-contract-runtime-entries",
      detail: "Campo obrigatório `runtimeEntries` deve ser string[]",
    });
  } else {
    contract.runtimeEntries = data.runtimeEntries;
  }

  const capability = data.capability as Record<string, unknown> | undefined;
  if (!capability || typeof capability !== "object") {
    violations.push({
      file,
      rule: "feature-contract-capability",
      detail: "Campo obrigatório `capability` inválido",
    });
  } else if (capability.mode === "manifest-key") {
    if (!isNonEmptyString(capability.key)) {
      violations.push({
        file,
        rule: "feature-contract-capability-key",
        detail: "`capability.key` é obrigatório quando mode=manifest-key",
      });
    } else {
      contract.capability = {
        mode: "manifest-key",
        key: capability.key,
      };
    }
  } else if (capability.mode === "none") {
    contract.capability = { mode: "none" };
  } else {
    violations.push({
      file,
      rule: "feature-contract-capability-mode",
      detail: "`capability.mode` deve ser `manifest-key` ou `none`",
    });
  }

  if (!isStringArray(data.docs)) {
    violations.push({
      file,
      rule: "feature-contract-docs",
      detail: "Campo obrigatório `docs` deve ser string[] não-vazio",
    });
  } else {
    contract.docs = data.docs;
    if (!data.docs.some((path) => path.endsWith("/README.md"))) {
      violations.push({
        file,
        rule: "feature-contract-docs-readme",
        detail: "`docs` deve incluir README.md da feature",
      });
    }
  }

  if (!isStringArray(data.fixtures)) {
    violations.push({
      file,
      rule: "feature-contract-fixtures",
      detail: "Campo obrigatório `fixtures` deve ser string[] não-vazio",
    });
  } else {
    contract.fixtures = data.fixtures;
  }

  if (!isStringArray(data.matrixIds)) {
    violations.push({
      file,
      rule: "feature-contract-matrix-ids",
      detail: "Campo obrigatório `matrixIds` deve ser string[] não-vazio",
    });
  } else {
    contract.matrixIds = data.matrixIds;
  }

  if (!isStringArray(data.tests)) {
    violations.push({
      file,
      rule: "feature-contract-tests",
      detail: "Campo obrigatório `tests` deve ser string[] não-vazio",
    });
  } else {
    contract.tests = data.tests;
  }

  if (violations.length > 0) {
    return { contract: null, violations };
  }
  return { contract: contract as FeatureContract, violations };
}

export function collectFeatureContracts(root: string): {
  contracts: FeatureContract[];
  violations: Violation[];
} {
  const featuresDir = resolve(root, FEATURES_DIR_REL);
  if (!existsSync(featuresDir)) {
    return {
      contracts: [],
      violations: [
        {
          file: featuresDir,
          rule: "features-dir-missing",
          detail: "Diretório packages/ts-native-compiler/src/features ausente",
        },
      ],
    };
  }

  const contracts: FeatureContract[] = [];
  const violations: Violation[] = [];

  for (const entry of readdirSync(featuresDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const contractPath = resolve(featuresDir, entry.name, "feature.contract.json");
    if (!existsSync(contractPath)) continue;
    const parsed = parseFeatureContractFile(contractPath);
    violations.push(...parsed.violations);
    if (parsed.contract) {
      contracts.push(parsed.contract);
    }
  }

  return { contracts, violations };
}

export function collectRegistrySymbols(root: string): {
  symbols: string[];
  violations: Violation[];
} {
  const file = resolve(root, FEATURE_REGISTRY_REL);
  if (!existsSync(file)) {
    return {
      symbols: [],
      violations: [
        {
          file,
          rule: "feature-registry-missing",
          detail: "Registry canônico ausente",
        },
      ],
    };
  }

  const content = readFileSync(file, "utf8");
  const match = content.match(
    /export const featureRegistry = \[([\s\S]*?)\]\s+as const;/m,
  );
  if (!match) {
    return {
      symbols: [],
      violations: [
        {
          file,
          rule: "feature-registry-array-missing",
          detail: "Não foi possível localizar `featureRegistry = [...] as const`",
        },
      ],
    };
  }

  // Line comments may follow an entry; drop them before splitting.
  const symbols = match[1]
    .replace(/\/\/[^\n]*/g, "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  return { symbols, violations: [] };
}

export function collectMatrixFixtureById(root: string): {
  byId: Map<string, string>;
  violations: Violation[];
} {
  const file = resolve(root, FEATURE_MATRIX_REL);
  if (!existsSync(file)) {
    return {
      byId: new Map<string, string>(),
      violations: [
        {
          file,
          rule: "feature-matrix-missing",
          detail: "feature-matrix.json ausente",
        },
      ],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return {
      byId: new Map<string, string>(),
      violations: [
        {
          file,
          rule: "feature-matrix-json-invalid",
          detail: "feature-matrix.json inválido (JSON)",
        },
      ],
    };
  }

  const byId = new Map<string, string>();
  const data = parsed as {
    features?: Array<{ id?: unknown; fixture?: unknown }>;
  };
  if (!Array.isArray(data.features)) {
    return {
      byId,
      violations: [
        {
          file,
          rule: "feature-matrix-features-invalid",
          detail: "Campo `features` inválido em feature-matrix.json",
        },
      ],
    };
  }

  for (const entry of data.features) {
    if (!isNonEmptyString(entry.id) || !isNonEmptyString(entry.fixture)) continue;
    byId.set(entry.id, entry.fixture);
  }
  return { byId, violations: [] };
}

export function collectRuntimeManifestKeys(root: string): {
  keys: RuntimeManifestKeys;
  violations: Violation[];
} {
  const file = resolve(root, CAPABILITY_TYPES_REL);
  if (!existsSync(file)) {
    return {
      keys: { interfaceKeys: new Set(), factoryKeys: new Set() },
      violations: [
        {
          file,
          rule: "runtime-capability-types-missing",
          detail: "Arquivo de capability types ausente",
        },
      ],
    };
  }

  const content = readFileSync(file, "utf8");
  const interfaceKeys = new Set<string>();
  const factoryKeys = new Set<string>();

  const ifaceMatch = content.match(
    /export interface RuntimeCapabilityManifest\s*{([\s\S]*?)}/m,
  );
  if (!ifaceMatch) {
    return {
      keys: { interfaceKeys, factoryKeys },
      violations: [
        {
          file,
          rule: "runtime-capability-interface-missing",
          detail: "Interface RuntimeCapabilityManifest não encontrada",
        },
      ],
    };
  }
  for (const line of ifaceMatch[1].split("\n")) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*:/);
    if (m) interfaceKeys.add(m[1]);
  }

  const returnMatch = content.match(
    /export function createEmptyRuntimeCapabilityManifest\(\): RuntimeCapabilityManifest\s*{\s*return\s*{([\s\S]*?)};\s*}/m,
  );
  if (!returnMatch) {
    return {
      keys: { interfaceKeys, factoryKeys },
      violations: [
        {
          file,
          rule: "runtime-capability-factory-missing",
          detail: "createEmptyRuntimeCapabilityManifest não encontrada",
        },
      ],
    };
  }
  for (const line of returnMatch[1].split("\n")) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*:/);
    if (m) factoryKeys.add(m[1]);
  }

  return {
    keys: { interfaceKeys, factoryKeys },
    violations: [],
  };
}

export function validateFeatureContractsState(
  state: FeatureContractValidationState,
): Violation[] {
  const violations: Violation[] = [];
  const contractBySlug = new Map<string, FeatureContract>();
  const contractByRegistrySymbol = new Map<string, FeatureContract>();

  for (const contract of state.contracts) {
    const file = `${FEATURES_DIR_REL}/${contract.slug}/feature.contract.json`;

    if (contractBySlug.has(contract.slug)) {
      violations.push({
        file,
        rule: "feature-contract-duplicate-slug",
        detail: `Slug duplicado no contrato: ${contract.slug}`,
      });
    } else {
      contractBySlug.set(contract.slug, contract);
    }

    if (contractByRegistrySymbol.has(contract.registrySymbol)) {
      violations.push({
        file,
        rule: "feature-contract-duplicate-registry-symbol",
        detail: `registrySymbol duplicado: ${contract.registrySymbol}`,
      });
    } else {
      contractByRegistrySymbol.set(contract.registrySymbol, contract);
    }

    for (const docPath of contract.docs) {
      if (!state.pathExists(docPath)) {
        violations.push({
          file,
          rule: "feature-contract-doc-missing",
          detail: `Doc declarada no contrato não existe: ${docPath}`,
        });
      }
    }

    for (const fixturePath of contract.fixtures) {
      if (!state.pathExists(fixturePath)) {
        violations.push({
          file,
          rule: "feature-contract-fixture-missing",
          detail: `Fixture declarada no contrato não existe: ${fixturePath}`,
        });
      }
    }

    for (const testPath of contract.tests) {
      if (!state.pathExists(testPath)) {
        violations.push({
          file,
          rule: "feature-contract-test-missing",
          detail: `Teste declarado no contrato não existe: ${testPath}`,
        });
      }
    }

    for (const runtimePath of contract.runtimeEntries ?? []) {
      if (!state.pathExists(posix.join(FEATURES_DIR_REL, contract.slug, runtimePath))) {
        violations.push({
          file,
          rule: "feature-contract-runtime-entry-missing",
          detail: `Runtime entry declarada no contrato não existe: ${runtimePath}`,
        });
      }
    }

    const fixtureSet = new Set(contract.fixtures);
    for (const matrixId of contract.matrixIds) {
      const fixture = state.matrixFixtureById.get(matrixId);
      if (!fixture) {
        violations.push({
          file,
          rule: "feature-contract-matrix-id-missing",
          detail: `matrixId ausente em feature-matrix.json: ${matrixId}`,
        });
        continue;
      }
      if (!fixtureSet.has(fixture)) {
        violations.push({
          file,
          rule: "feature-contract-matrix-fixture-mismatch",
          detail:
            `matrixId ${matrixId} aponta para fixture fora do contrato (${fixture})`,
        });
      }
    }

    if (contract.capability.mode === "manifest-key") {
      const key = contract.capability.key;
      if (!state.manifestKeys.interfaceKeys.has(key)) {
        violations.push({
          file,
          rule: "feature-contract-capability-manifest-key-interface",
          detail:
            `Capability key ausente em RuntimeCapabilityManifest: ${key}`,
        });
      }
      if (!state.manifestKeys.factoryKeys.has(key)) {
        violations.push({
          file,
          rule: "feature-contract-capability-manifest-key-factory",
          detail:
            `Capability key ausente em createEmptyRuntimeCapabilityManifest: ${key}`,
        });
      }
    }
  }

  for (const slug of state.featureIndexSlugs) {
    if (!contractBySlug.has(slug)) {
      violations.push({
        file: `${FEATURES_DIR_REL}/${slug}/index.ts`,
        rule: "feature-contract-missing-for-feature-folder",
        detail: `Feature folder com index.ts sem feature.contract.json: ${slug}`,
      });
    }
  }

  for (const symbol of state.registrySymbols) {
    if (!contractByRegistrySymbol.has(symbol)) {
      violations.push({
        file: FEATURE_REGISTRY_REL,
        rule: "feature-contract-missing-for-registry-symbol",
        detail: `Símbolo registrado sem contrato correspondente: ${symbol}`,
      });
    }
  }

  for (const contract of state.contracts) {
    if (!state.registrySymbols.includes(contract.registrySymbol)) {
      violations.push({
        file: `${FEATURES_DIR_REL}/${contract.slug}/feature.contract.json`,
        rule: "feature-contract-not-registered",
        detail:
          `Feature declarada no contrato não está no registry: ${contract.registrySymbol}`,
      });
    }
    if (!state.featureIndexSlugs.includes(contract.slug)) {
      violations.push({
        file: `${FEATURES_DIR_REL}/${contract.slug}/feature.contract.json`,
        rule: "feature-contract-folder-mismatch",
        detail:
          `Contrato aponta slug sem index.ts correspondente: ${contract.slug}`,
      });
    }
  }

  return violations;
}

export function validateFeatureContractsOnDisk(root: string): Violation[] {
  const contractsData = collectFeatureContracts(root);
  const registryData = collectRegistrySymbols(root);
  const matrixData = collectMatrixFixtureById(root);
  const manifestData = collectRuntimeManifestKeys(root);
  const featureIndexSlugs = collectFeatureIndexSlugs(root);

  const stateViolations = validateFeatureContractsState({
    contracts: contractsData.contracts,
    featureIndexSlugs,
    registrySymbols: registryData.symbols,
    matrixFixtureById: matrixData.byId,
    manifestKeys: manifestData.keys,
    pathExists: (repoRelativePath: string) =>
      existsSync(resolve(root, repoRelativePath)),
  });

  return [
    ...contractsData.violations,
    ...registryData.violations,
    ...matrixData.violations,
    ...manifestData.violations,
    ...stateViolations,
  ];
}

export function orderContractsForRegistry(
  contracts: FeatureContract[],
): FeatureContract[] {
  const byId = new Map(contracts.map((contract) => [contract.id, contract]));
  const ordered: FeatureContract[] = [];
  for (const id of FEATURE_REGISTRY_BASE_IDS) {
    const contract = byId.get(id);
    if (!contract) continue;
    ordered.push(contract);
    byId.delete(id);
  }
  const extra = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  return [...ordered, ...extra];
}

export function buildRegistrySourceFromContracts(
  contracts: FeatureContract[],
): string {
  const ordered = orderContractsForRegistry(contracts);
  const importLines = ordered.map(
    (contract) =>
      `import { ${contract.registrySymbol} } from "./${contract.slug}/index.ts";`,
  );
  const symbols = ordered.map((contract) => contract.registrySymbol);
  const exportLines = symbols.map((symbol) => `  ${symbol},`);
  const registryLines = symbols.map((symbol) => `  ${symbol},`);

  return `/**
 * Canonical registry for native feature modules.
 *
 * Order is deterministic and part of compile pipeline behavior.
 */
${importLines.join("\n")}

export {
${exportLines.join("\n")}
};

export const featureRegistry = [
${registryLines.join("\n")}
] as const;
`;
}
