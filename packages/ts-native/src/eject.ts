/**
 * `ts-native eject --platform macos|android`: traz o host para dentro do projeto, para a pessoa mudar janela, tema, servicos...
 *
 * O host e o mesmo do compilador, copiado sem reescrever: o que e do app chega por fora (`-P` no Gradle, argumentos no macOS). No Android a
 * copia ganha esses valores no `gradle.properties`, para abrir no Android Studio e construir sem o `ts-native`.
 * No Windows e no iOS a janela e codigo do motor, dentro do mesmo programa: nao ha o que copiar.
 */
import { appendFileSync, cpSync, existsSync, realpathSync } from "node:fs";
import { basename, relative, resolve } from "node:path";
import { androidTools } from "@meedwire/ts-native-ui-app/hosts";
import { appId } from "./build-app.ts";
import { canonicalHostDir, hostDirFor, type Platform, type ProjectContext } from "./project.ts";

/** Saida de build e o que e so desta maquina. */
const LEFT_OUT = new Set([".cxx", ".gradle", ".idea", ".kotlin", "build", ".DS_Store", "local.properties"]);

export function ejectHost(ctx: ProjectContext, platform: Platform): string {
  const target = resolve(ctx.root, platform), source = canonicalHostDir(platform);
  if (hostDirFor(ctx, platform).ejected) throw new Error(`eject: ${platform} ja existe em ${target}; remova a pasta antes (copiar por cima apagaria o que voce mudou)`);
  if (source === "" || !existsSync(source)) throw new Error(`eject: ${platform} nao tem host para copiar: a janela e codigo do proprio programa`);
  cpSync(source, target, { recursive: true, filter: (from) => !LEFT_OUT.has(basename(from)) });
  if (platform === "android") {
    const { ntuiCompiler } = androidTools(), from = realpathSync(target);
    appendFileSync(resolve(target, "gradle.properties"), `
# O app (app/build.gradle.kts diz o que cada um e)
ntuiCompiler=${relative(from, ntuiCompiler)}
ntuiEntry=../${ctx.manifest.entry}
ntuiAppId=${appId(ctx.manifest)}
ntuiAppName=${ctx.manifest.title ?? ctx.manifest.name}
ntuiPermissions=${(ctx.manifest.android?.permissions ?? []).join(",")}
`);
  }
  console.log(`[ts-native] host ${platform} copiado para ${relative(ctx.root, target)}/; "ts-native build" e "run" passam a usar esta copia`);
  return target;
}
