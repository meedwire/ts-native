import type { Platform, ProjectManifest, TemplateKind } from "../project.ts";

/**
 * Um molde e uma funcao pura de contexto -> arquivos. `init.ts` e quem escreve
 * no disco, monta o package.json e roda `bun install`; o molde so descreve.
 */
export interface TemplateContext {
  name: string;
  platforms: Platform[];
  projectRoot: string;
  /** Como o projeto pede um pacote do ts-native (ver `dependency.ts`). */
  dependencyOn(packageName: string): string;
}

export interface ProjectTemplate {
  kind: TemplateKind;
  /** Entry relativa a raiz do projeto, gravada no manifesto. */
  entry: string;
  /** Arquivos a criar: caminho relativo -> conteudo. Inclui tsconfig, README, .gitignore. */
  files(ctx: TemplateContext): Record<string, string>;
  dependencies(ctx: TemplateContext): Record<string, string>;
  devDependencies(ctx: TemplateContext): Record<string, string>;
  /** Scripts do package.json do projeto; devem chamar `ts-native ...`, nunca scripts locais. */
  scripts(ctx: TemplateContext): Record<string, string>;
  /** Campos extras do manifesto (`css`, `artifact`). */
  manifestExtras?(ctx: TemplateContext): Partial<Pick<ProjectManifest, "artifact">>;
}
