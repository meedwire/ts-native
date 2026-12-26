/**
 * Feature graph loader/validator for core + external features.
 */
import { existsSync, readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import type {
  AnyFeatureModule,
  FeatureDescriptor,
} from "../features/contracts.ts";
import type { ExternalFeatureDescriptor } from "./external-features.ts";

interface CoreFeatureContract {
  id: string;
  slug: string;
  requiresFeatures: string[];
  runtimeEntries: string[];
}

function readJson<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return null;
  }
}

const FEATURES_DIR = resolve(import.meta.dir, "../features");

/** Caminhos dos contratos core, na ordem de busca. */
function coreFeatureContractPaths(): string[] {
  return readdirSync(FEATURES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => resolve(FEATURES_DIR, entry.name, "feature.contract.json"));
}

/**
 * Lê cada contrato core uma vez. Antes, cada feature do registro percorria a lista
 * inteira lendo e parseando JSON até achar o seu id (~1.000 leituras por compilação
 * para 45 contratos).
 */
function readCoreFeatureContracts(): Map<string, CoreFeatureContract> {
  const byId = new Map<string, CoreFeatureContract>();
  for (const contractPath of coreFeatureContractPaths()) {
    const parsed = readJson<CoreFeatureContract>(contractPath);
    if (parsed && !byId.has(parsed.id)) byId.set(parsed.id, parsed);
  }
  return byId;
}

export function loadCoreFeatureDescriptors(params: {
  registry: readonly AnyFeatureModule[];
}): FeatureDescriptor[] {
  const contracts = readCoreFeatureContracts();
  return params.registry.map((feature) => {
    const contract = contracts.get(feature.id);
    if (!contract) {
      throw new Error(
        `[compile] [feature] contrato core ausente para ${feature.id}`,
      );
    }
    // `runtimeEntries` parte da pasta da feature, como num pacote de feature externa parte da pasta do pacote.
    const rootDir = resolve(FEATURES_DIR, contract.slug);
    return {
      featureId: contract.id,
      feature,
      rootDir,
      requiresFeatures: contract.requiresFeatures,
      runtimeEntries: contract.runtimeEntries.map((entry) =>
        resolve(rootDir, entry),
      ),
      source: "core",
    };
  });
}

function validateFeatureDescriptors(
  descriptors: readonly FeatureDescriptor[],
): string[] {
  const errors: string[] = [];
  const byId = new Map<string, FeatureDescriptor>();
  for (const descriptor of descriptors) {
    if (byId.has(descriptor.featureId)) {
      errors.push(
        `[compile] [feature] featureId duplicado ${descriptor.featureId}`,
      );
      continue;
    }
    byId.set(descriptor.featureId, descriptor);
    for (const runtimeEntry of descriptor.runtimeEntries) {
      if (!existsSync(runtimeEntry)) {
        errors.push(
          `[compile] [feature] runtime entry ausente para ${descriptor.featureId}: ${runtimeEntry}`,
        );
      }
    }
  }

  for (const descriptor of descriptors) {
    for (const requiredFeature of descriptor.requiresFeatures) {
      if (!byId.has(requiredFeature)) {
        errors.push(
          `[compile] [feature] ${descriptor.featureId} requer feature não registrada: ${requiredFeature}`,
        );
      }
    }
  }

  const externalDescriptors = descriptors.filter(
    (descriptor): descriptor is ExternalFeatureDescriptor =>
      descriptor.source === "external",
  );
  const visiting = new Set<string>();
  const visited = new Set<string>();

  const visit = (descriptor: ExternalFeatureDescriptor, trail: string[]): void => {
    if (visited.has(descriptor.featureId)) return;
    if (visiting.has(descriptor.featureId)) {
      const cycle = [...trail, descriptor.featureId].join(" -> ");
      errors.push(
        `[compile] [feature] ciclo entre features externas não suportado: ${cycle}`,
      );
      return;
    }
    visiting.add(descriptor.featureId);
    const nextTrail = [...trail, descriptor.featureId];
    for (const requiredFeature of descriptor.requiresFeatures) {
      const dep = externalDescriptors.find(
        (entry) => entry.featureId === requiredFeature,
      );
      if (dep) visit(dep, nextTrail);
    }
    visiting.delete(descriptor.featureId);
    visited.add(descriptor.featureId);
  };

  for (const descriptor of externalDescriptors) {
    visit(descriptor, []);
  }

  return errors;
}

function sortExternalDescriptors(
  descriptors: readonly ExternalFeatureDescriptor[],
): ExternalFeatureDescriptor[] {
  const byId = new Map(descriptors.map((descriptor) => [descriptor.featureId, descriptor]));
  const visited = new Set<string>();
  const ordered: ExternalFeatureDescriptor[] = [];

  const visit = (descriptor: ExternalFeatureDescriptor): void => {
    if (visited.has(descriptor.featureId)) return;
    visited.add(descriptor.featureId);
    const deps = descriptor.requiresFeatures
      .map((featureId) => byId.get(featureId))
      .filter((entry): entry is ExternalFeatureDescriptor => Boolean(entry))
      .sort((a, b) => a.featureId.localeCompare(b.featureId));
    for (const dep of deps) visit(dep);
    ordered.push(descriptor);
  };

  for (const descriptor of [...descriptors].sort((a, b) =>
    a.featureId.localeCompare(b.featureId),
  )) {
    visit(descriptor);
  }
  return ordered;
}

export function buildFeatureGraph(params: {
  core: FeatureDescriptor[];
  external: ExternalFeatureDescriptor[];
}): { descriptors: FeatureDescriptor[]; errors: string[] } {
  const descriptors = [...params.core, ...params.external];
  const errors = validateFeatureDescriptors(descriptors);
  if (errors.length > 0) {
    return { descriptors: [], errors };
  }

  return {
    descriptors: [
      ...params.core,
      ...sortExternalDescriptors(params.external),
    ],
    errors: [],
  };
}
