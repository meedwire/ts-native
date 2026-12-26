#!/usr/bin/env bun
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { resolve } from "path";
import type { FeatureContract } from "./feature-contracts.ts";
import {
  buildRegistrySourceFromContracts,
  collectFeatureContracts,
} from "./feature-contracts.ts";

interface CliOptions {
  id: string;
  slug: string;
  capability: string;
  title: string;
  mode: "run" | "compile";
  quick: boolean;
  dryRun: boolean;
}

interface MatrixEntry {
  id: string;
  feature: string;
  status: "supported" | "partial" | "unsupported";
  mode: "run" | "compile";
  fixture: string;
  assertions: Record<string, unknown>;
  quick?: boolean;
}

const ROOT = resolve(import.meta.dir, "..");
const PACKAGE_JSON = resolve(ROOT, "package.json");
const FEATURES_DIR = resolve(ROOT, "packages/ts-native-compiler/src/features");
const FEATURE_MATRIX_JSON = resolve(ROOT, "feature-matrix.json");
const FEATURE_MATRIX_MD = resolve(ROOT, "documentation/reference/FEATURE_MATRIX.md");
const FEATURE_REGISTRY_TS = resolve(ROOT, "packages/ts-native-compiler/src/features/registry.ts");

function parseArgValue(name: string): string | null {
  const direct = process.argv.find((arg) => arg.startsWith(`--${name}=`));
  if (direct) return direct.split("=")[1] ?? null;
  const index = process.argv.findIndex((arg) => arg === `--${name}`);
  if (index >= 0) return process.argv[index + 1] ?? null;
  return null;
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function usageAndExit(): never {
  console.error(
    "Uso: bun run feature:new --id <native:foo> --slug <foo> --capability <manifestKey|none> [--title <texto>] [--mode run|compile] [--quick] [--dry-run]",
  );
  process.exit(1);
}

function parseOptions(): CliOptions {
  const id = parseArgValue("id");
  const slug = parseArgValue("slug");
  const capability = parseArgValue("capability");
  const modeRaw = parseArgValue("mode") ?? "run";
  const titleRaw = parseArgValue("title");

  if (!id || !slug || !capability) usageAndExit();
  if (!/^[a-z][a-z0-9-]*$/.test(slug)) {
    console.error("[feature:new] slug inválido. Use [a-z][a-z0-9-]*");
    process.exit(1);
  }
  if (modeRaw !== "run" && modeRaw !== "compile") {
    console.error("[feature:new] --mode deve ser run ou compile");
    process.exit(1);
  }

  return {
    id,
    slug,
    capability,
    title: titleRaw && titleRaw.trim().length > 0 ? titleRaw.trim() : `Feature ${id}`,
    mode: modeRaw,
    quick: hasFlag("quick"),
    dryRun: hasFlag("dry-run"),
  };
}

function toPascalCase(input: string): string {
  return input
    .split(/[^a-zA-Z0-9]/)
    .filter((part) => part.length > 0)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join("");
}

function buildRegistrySymbol(id: string, slug: string): string {
  if (id.startsWith("native:")) {
    const name = id.slice("native:".length);
    return `native${toPascalCase(name)}Feature`;
  }
  return `${toPascalCase(slug)}Feature`;
}

function buildContract(options: CliOptions, registrySymbol: string): FeatureContract {
  return {
    id: options.id,
    slug: options.slug,
    registrySymbol,
    requiresFeatures: [],
    runtimeEntries: ["runtime/index.ts"],
    capability:
      options.capability === "none"
        ? { mode: "none" }
        : { mode: "manifest-key", key: options.capability },
    docs: [`packages/ts-native-compiler/src/features/${options.slug}/README.md`],
    fixtures: [buildFixturePath(options)],
    matrixIds: [`${options.slug}_basic`],
    tests: [`packages/ts-native-compiler/src/features/${options.slug}/${options.slug}.test.ts`],
  };
}

function buildFixtureDomain(options: CliOptions): string {
  return options.id.startsWith("native:")
    ? `native-${options.slug}`
    : options.slug;
}

function buildFixturePath(options: CliOptions): string {
  return `fixtures/checks/${buildFixtureDomain(options)}/${options.slug}_basic.ts`;
}

function buildFeatureIndexSource(options: CliOptions, registrySymbol: string): string {
  const bindingsType = `${toPascalCase(options.slug)}Bindings`;
  return `/**
 * ${options.id} feature orchestrator.
 */
import ts from "typescript";
import { resolve } from "path";
import type { FeatureModule } from "../contracts.ts";

export interface ${bindingsType} {
  enabled: boolean;
}

export const ${registrySymbol}: FeatureModule<${bindingsType}, {}> = {
  id: "${options.id}",
  collectBindings(program: ts.Program): ${bindingsType} {
    void program;
    return { enabled: false };
  },
  collectRuntimeCapabilities(): void {},
  runtimeCapabilitiesFromManifest() {
    return {};
  },
  runtimeModules() {
    return [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }];
  },
  transformStatements(params) {
    return params.statements;
  },
  extendSkipNames(): void {},
};
`;
}

function buildFeatureRuntimeSource(options: CliOptions): string {
  return `export const ${options.slug.replaceAll("-", "_")}_runtime_ready = true;
`;
}

function buildFeatureReadme(options: CliOptions): string {
  return `# ${options.title}

Responsabilidade:
- orquestrar bindings, runtime e transforms da feature \`${options.id}\`.

Fronteira:
- manter coordenação no módulo de feature;
- delegar semântica para runtime/optimizer quando necessário.

Contrato:
- este módulo deve cumprir o contrato em \`feature.contract.json\`.
`;
}

function buildFeatureTest(options: CliOptions): string {
  return `import { test, expect } from "bun:test";
import { readFileSync } from "fs";
import { resolve } from "path";

test("${options.slug} feature contract scaffold", () => {
  const contractPath = resolve(import.meta.dir, "feature.contract.json");
  const contract = JSON.parse(readFileSync(contractPath, "utf8")) as { id?: string; slug?: string };
  expect(contract.id).toBe("${options.id}");
  expect(contract.slug).toBe("${options.slug}");
});
`;
}

function buildFixture(options: CliOptions): string {
  if (options.mode === "compile") {
    return `// Fixture scaffold para ${options.id} (compile-only).
`;
  }
  return `import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("${options.slug}-basic", () => {
  it("scaffold", () => {
    expect(1).toBe(1);
    console.log("${options.slug.toUpperCase().replaceAll("-", "_")}_DONE");
  });
});
`;
}

function buildMatrixEntry(options: CliOptions): MatrixEntry {
  return {
    id: `${options.slug}_basic`,
    feature: `${options.title} (scaffold)`,
    status: "unsupported",
    mode: options.mode,
    fixture: buildFixturePath(options),
    assertions: {},
    ...(options.quick ? { quick: true } : {}),
  };
}

function updateMatrixJson(options: CliOptions): string {
  const parsed = JSON.parse(readFileSync(FEATURE_MATRIX_JSON, "utf8")) as {
    version: number;
    features: MatrixEntry[];
  };
  if (!Array.isArray(parsed.features)) {
    throw new Error("[feature:new] feature-matrix.json inválido");
  }

  const next = buildMatrixEntry(options);
  const index = parsed.features.findIndex((entry) => entry.id === next.id);
  if (index >= 0) parsed.features[index] = next;
  else parsed.features.push(next);
  return JSON.stringify(parsed, null, 2) + "\n";
}

function updateFeatureMatrixMarkdown(options: CliOptions): string {
  const content = readFileSync(FEATURE_MATRIX_MD, "utf8");
  const rowId = `${options.slug}_basic`;
  const row =
    `| \`${rowId}\` | ${options.title} (scaffold) | \`unsupported\` | \`${options.mode}\` | \`${buildFixturePath(options)}\` |`;
  const escapedRowId = rowId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rowRe = new RegExp("^\\| `" + escapedRowId + "` \\|.*$", "m");
  if (rowRe.test(content)) {
    return content.replace(rowRe, row);
  }
  const marker = "\n## Regras de Interpretação";
  const idx = content.indexOf(marker);
  if (idx < 0) {
    return `${content.trimEnd()}\n${row}\n`;
  }
  return `${content.slice(0, idx).trimEnd()}\n${row}\n${content.slice(idx)}`;
}

function upsert(path: string, content: string, dryRun: boolean): void {
  if (dryRun) {
    console.log(`[dry-run] write ${path}`);
    return;
  }
  mkdirSync(resolve(path, ".."), { recursive: true });
  writeFileSync(path, content, "utf8");
  console.log(`[write] ${path}`);
}

function assertPackageScriptExists(): void {
  const pkg = JSON.parse(readFileSync(PACKAGE_JSON, "utf8")) as {
    scripts?: Record<string, string>;
  };
  if (!pkg.scripts?.["feature:new"]) {
    throw new Error(
      "[feature:new] script ausente em package.json. Adicione `feature:new` antes de usar o gerador.",
    );
  }
}

function main(): void {
  const options = parseOptions();
  assertPackageScriptExists();

  const featureDir = resolve(FEATURES_DIR, options.slug);
  if (existsSync(featureDir)) {
    throw new Error(`[feature:new] pasta da feature já existe: ${featureDir}`);
  }

  const registrySymbol = buildRegistrySymbol(options.id, options.slug);
  const contract = buildContract(options, registrySymbol);

  const currentContracts = collectFeatureContracts(ROOT);
  if (currentContracts.violations.length > 0) {
    throw new Error(
      `[feature:new] contratos atuais inválidos. Corrija antes de gerar nova feature (${currentContracts.violations.length} erro(s))`,
    );
  }
  if (currentContracts.contracts.some((entry) => entry.id === contract.id)) {
    throw new Error(`[feature:new] id já existe: ${contract.id}`);
  }
  if (currentContracts.contracts.some((entry) => entry.slug === contract.slug)) {
    throw new Error(`[feature:new] slug já existe: ${contract.slug}`);
  }
  if (
    currentContracts.contracts.some(
      (entry) => entry.registrySymbol === contract.registrySymbol,
    )
  ) {
    throw new Error(
      `[feature:new] registrySymbol já existe: ${contract.registrySymbol}`,
    );
  }

  upsert(
    resolve(featureDir, "index.ts"),
    buildFeatureIndexSource(options, registrySymbol),
    options.dryRun,
  );
  upsert(
    resolve(featureDir, "README.md"),
    buildFeatureReadme(options),
    options.dryRun,
  );
  upsert(
    resolve(featureDir, "runtime/index.ts"),
    buildFeatureRuntimeSource(options),
    options.dryRun,
  );
  upsert(
    resolve(featureDir, "feature.contract.json"),
    JSON.stringify(contract, null, 2) + "\n",
    options.dryRun,
  );
  upsert(
    resolve(featureDir, `${options.slug}.test.ts`),
    buildFeatureTest(options),
    options.dryRun,
  );
  upsert(
    resolve(ROOT, buildFixturePath(options)),
    buildFixture(options),
    options.dryRun,
  );

  const nextContracts = [...currentContracts.contracts, contract];
  upsert(
    FEATURE_REGISTRY_TS,
    buildRegistrySourceFromContracts(nextContracts),
    options.dryRun,
  );
  upsert(FEATURE_MATRIX_JSON, updateMatrixJson(options), options.dryRun);
  upsert(FEATURE_MATRIX_MD, updateFeatureMatrixMarkdown(options), options.dryRun);

  console.log(
    options.dryRun
      ? `[feature:new] dry-run concluído para ${options.id}`
      : `[feature:new] feature criada: ${options.id}`,
  );
}

main();
