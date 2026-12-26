/**
 * `ts-native init`: cria `<parentDir>/<name>` a partir de um molde.
 *
 * O projeto gerado NAO carrega toolchain: ela vem com a dependencia
 * `@meedwire/ts-native`, e os scripts so chamam `ts-native build|run`. Por isso o
 * `bun install` daqui importa — e ele que cria `node_modules/.bin/ts-native`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import {
  assertPlatformsAllowed,
  writeManifest,
  type Platform,
  type ProjectManifest,
  type TemplateKind,
} from "./project.ts";
import { dependencyOn } from "./dependency.ts";
import { appTemplate } from "./templates/app.ts";
import { libTemplate } from "./templates/lib.ts";
import type { ProjectTemplate, TemplateContext } from "./templates/types.ts";

export interface InitOptions {
  name: string;
  template: Exclude<TemplateKind, "rn-module">;
  platforms: Platform[];
  /** Pasta pai onde `<name>/` sera criada (default: cwd). */
  parentDir: string;
  install: boolean;
}

const TEMPLATES: Record<Exclude<TemplateKind, "rn-module">, ProjectTemplate> = { lib: libTemplate, app: appTemplate };

function writeProjectFile(root: string, relPath: string, content: string): void {
  const path = resolve(root, relPath);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf8");
}

function runInstall(root: string): void {
  console.log("[ts-native] instalando dependencias (bun install)...");
  // `process.execPath` e o proprio bun que esta rodando: nao depende de "bun" no
  // PATH. `env` explicito porque o filho precisa ver o ambiente inteiro.
  const result = spawnSync(process.execPath, ["install"], { cwd: root, stdio: "inherit", env: { ...process.env } });
  if (result.status === 0) return;
  const detail = result.error ? result.error.message : `saiu com ${result.status ?? "sinal"}`;
  console.error(`[ts-native] aviso: "bun install" ${detail}; rode "bun install" dentro de ${root} antes de "bun run build"`);
}

/** Os passos saem dos scripts do molde: `lib` tem build/start, `app` tem build + uma por plataforma. */
function printNextSteps(root: string, install: boolean, scripts: Record<string, string>): void {
  const rel = relative(process.cwd(), root);
  const where = !rel || rel.startsWith("..") ? root : rel;
  const steps = [`cd ${where}`];
  if (!install) steps.push("bun install");
  for (const script of Object.keys(scripts)) steps.push(`bun run ${script}`);
  console.log(`[ts-native] proximos passos:\n  ${steps.join("\n  ")}`);
}

/** Cria `<parentDir>/<name>` a partir do molde e roda `bun install`. Devolve a raiz criada. */
export function initProject(options: InitOptions): string {
  const { name, template, platforms, install } = options;
  // Recusar alto ANTES de tocar no disco: meia pasta na mao da pessoa e pior que
  // um erro. `index.ts` ja valida, mas quem chama a funcao direto tambem tem de
  // esbarrar nisso.
  assertPlatformsAllowed(template, platforms);

  // `realpath` do pai: em /tmp (symlink para /private/tmp no macOS) o relativo
  // lexico do `link:` sairia errado.
  const parentDir = existsSync(options.parentDir) ? realpathSync(options.parentDir) : resolve(options.parentDir);
  const root = resolve(parentDir, name);
  if (existsSync(root)) {
    const entries = readdirSync(root).filter((entry) => entry !== ".DS_Store");
    if (entries.length > 0) {
      throw new Error(`init: ${root} ja existe e nao esta vazia (${entries.length} item(ns)); escolha outro nome ou apague a pasta`);
    }
  }

  const ctx: TemplateContext = {
    name,
    platforms,
    projectRoot: root,
    dependencyOn: (packageName) => dependencyOn(packageName, root),
  };

  // Tudo que o molde produz e calculado ANTES do primeiro `mkdir`: um molde
  // incompleto falha sem deixar esqueleto de projeto para tras.
  const blueprint = TEMPLATES[template];
  const files = blueprint.files(ctx);
  const packageJson = {
    name,
    private: true,
    type: "module",
    scripts: blueprint.scripts(ctx),
    // `dependencies` sempre presente, mesmo vazio: o compilador descobre
    // provedores de modulo virtual SO por dependencies/devDependencies do
    // package.json mais proximo da entry — um app sem a dependencia certa
    // compila vazio, em silencio.
    dependencies: blueprint.dependencies(ctx),
    devDependencies: { ...blueprint.devDependencies(ctx), "@meedwire/ts-native": ctx.dependencyOn("@meedwire/ts-native") },
  };
  const manifest: ProjectManifest = {
    name,
    template,
    entry: blueprint.entry,
    platforms: [...platforms],
    ...blueprint.manifestExtras?.(ctx),
  };

  mkdirSync(root, { recursive: true });
  writeProjectFile(root, "package.json", JSON.stringify(packageJson, null, 2) + "\n");
  writeManifest(root, manifest);
  for (const [relPath, content] of Object.entries(files)) writeProjectFile(root, relPath, content);

  console.log(`[ts-native] projeto "${options.name}" (molde ${options.template}) criado em ${root}`);
  if (install) runInstall(root);
  printNextSteps(root, install, packageJson.scripts);
  return root;
}
