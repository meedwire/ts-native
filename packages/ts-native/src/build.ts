import { buildRnModule } from "./build-rn-module.ts";
import { buildApp } from "./build-app.ts";
import { buildLib } from "./build-lib.ts";
import { assertPlatformsAllowed, type BuildOptions, type BuildOutput, type Platform, type ProjectContext } from "./project.ts";

/** Despacha por molde. Cada plataforma produz um `BuildOutput`; falha em uma nao esconde as outras. */
export function buildProject(ctx: ProjectContext, platforms: Platform[], options: BuildOptions): BuildOutput[] {
  assertPlatformsAllowed(ctx.manifest.template, platforms);
  if (ctx.manifest.template === "rn-module") return buildRnModule(ctx, platforms, options);
  const outputs: BuildOutput[] = [];
  const failures: string[] = [];
  for (const platform of platforms) {
    try {
      outputs.push(ctx.manifest.template === "app" ? buildApp(ctx, platform, options) : buildLib(ctx, platform, options));
    } catch (error) {
      failures.push(`${platform}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const output of outputs) {
    console.log(`[ts-native] ${output.platform}: ${output.kind} -> ${output.artifact}`);
    for (const note of output.notes) console.log(`[ts-native]   ${note}`);
  }
  if (failures.length > 0) throw new Error(`build falhou em ${failures.length} plataforma(s):\n  ${failures.join("\n  ")}`);
  return outputs;
}
