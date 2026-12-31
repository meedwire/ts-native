/**
 * `Intl`, and the methods of the language that say something in a language of people: `n.toLocaleString(…)`. Each piece of the runtime is woven only when
 * the program uses it (`calls.ts`), and the languages go with the calls (`tables.ts`).
 */
import type ts from "typescript";
import { resolve } from "path";
import type { IntlRuntime, NativeIntlRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";
import { intlRuntimes } from "./calls.ts";
import { citedLocales } from "./locales.ts";
import { IntlProblem } from "./plan.ts";

interface IntlBindings {
  used: IntlRuntime[];
}

export const nativeIntlFeature: FeatureModule<IntlBindings, NativeIntlRuntimeCapabilities> = {
  id: "native:intl",
  collectBindings(program: ts.Program): IntlBindings {
    const checker = program.getTypeChecker(), used = new Set<IntlRuntime>();
    citedLocales(program);
    for (const source of program.getSourceFiles()) {
      if (source.isDeclarationFile) continue;
      try {
        for (const one of intlRuntimes(source, checker)) used.add(one);
      } catch (error) {
        // A form that is refused: the checks of the language say it.
        if (!(error instanceof IntlProblem)) throw error;
      }
    }
    return { used: [...used].sort() };
  },
  collectRuntimeCapabilities(params): void {
    params.manifest.nativeIntl.used = params.bindings.used;
  },
  collectRuntimeCapabilitiesFromRuntimeSources(): void {},
  runtimeCapabilitiesFromManifest(params): NativeIntlRuntimeCapabilities {
    return params.manifest.nativeIntl;
  },
  runtimeModules(params) {
    return params.capabilities.used.map((name) => ({ entryPath: resolve(import.meta.dir, `runtime/${name}.ts`) }));
  },
  transformStatements(params) {
    return params.statements;
  },
  extendSkipNames(): void {},
};
