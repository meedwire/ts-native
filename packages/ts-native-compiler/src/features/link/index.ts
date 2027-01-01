/**
 * native:link feature orchestrator.
 *
 * Declaração de requisito de link, sem runtime: `framework("Security")` não
 * gera código nenhum. A feature faz duas coisas — coleta os requisitos
 * (`collectBindings`) e apaga as chamadas do programa (`transformStatements`),
 * para que não sobrem como chamada a identificador inexistente no emissor.
 *
 * Ver `features/link/bindings.ts` para o porquê da API e para a relação com
 * platform-files.
 */
import type ts from "typescript";
import {
  collectGlobalNativeLinkBindings,
  nativeLinkArguments,
  type NativeLinkBindings,
} from "./bindings.ts";
import type { TopLevelStmt } from "../../ir/nodes.ts";
import type { FeatureModule } from "../contracts.ts";

export type { NativeLinkBindings } from "./bindings.ts";
// Reexportado para o pipeline: `scripts/check-architecture.ts` proibe qualquer
// arquivo do compiler fora de features/* de importar o interior de uma feature.
export { nativeLinkArguments };

/** Identifica o statement de topo `framework("X");` para descartá-lo. */
function isLinkDeclarationStatement(
  statement: TopLevelStmt,
  bindings: NativeLinkBindings,
): boolean {
  if (statement.kind !== "expr") return false;
  const node = statement.ir;
  if (!node || node.kind !== "Call") return false;
  const callee = node.callee;
  if (!callee || callee.kind !== "Identifier") return false;
  return bindings.declaratorByLocalName.has(callee.name);
}

export const nativeLinkFeature: FeatureModule<NativeLinkBindings, {}> = {
  id: "native:link",
  collectBindings(program: ts.Program): NativeLinkBindings {
    return collectGlobalNativeLinkBindings(program);
  },
  collectRuntimeCapabilities(): void {
    // Sem runtime: nada a marcar no manifesto.
  },
  runtimeCapabilitiesFromManifest() {
    return {};
  },
  androidPermissions: (bindings) => bindings.needs.androidPermissions ?? [],
  validatePrerequisites(params): string[] {
    return params.bindings.errors;
  },
  runtimeModules() {
    return [];
  },
  transformStatements(params): TopLevelStmt[] {
    if (!params.bindings.hasNativeLink) return params.statements;
    return params.statements.filter(
      (statement) => !isLinkDeclarationStatement(statement, params.bindings),
    );
  },
  extendSkipNames(namesToSkip, bindings): void {
    for (const localName of bindings.declaratorByLocalName.keys()) {
      namesToSkip.add(localName);
    }
  },
};
