import type { ProjectTemplate, TemplateContext } from "./types.ts";

/**
 * Molde "lib": codigo sem UI (servidor, biblioteca, modulo).
 *
 * O projeto gerado nao tem script de toolchain nenhum: os scripts abaixo so
 * chamam `node_modules/.bin/ts-native`, que vem com `@meedwire/ts-native`.
 */

function mainTs(ctx: TemplateContext): string {
  return `import { console } from "native:console";

/**
 * Retorno CALCULADO de proposito: se o binario imprimir 55, ele executou este
 * arquivo, e nao apenas o runtime do compilador.
 */
function fibonacci(n: number): number {
  let anterior = 0;
  let atual = 1;
  for (let i = 0; i < n; i += 1) {
    const proximo = anterior + atual;
    anterior = atual;
    atual = proximo;
  }
  return anterior;
}

console.log("ola de ${ctx.name}, compilado por ts-native");
console.log("fibonacci(10) =", fibonacci(10));
`;
}

function tsconfigJson(): string {
  return `{
  // Alvo, libs e regras estritas do ts-native.
  "extends": "@meedwire/ts-native-types/tsconfig.json",
  "include": ["./src/**/*.ts"]
}
`;
}

function nativeEnvDts(): string {
  return `/// <reference types="@meedwire/ts-native-types" />
`;
}

function readme(ctx: TemplateContext): string {
  return `# ${ctx.name}

Projeto ts-native (molde \`lib\`): TypeScript compilado direto para codigo
nativo, sem runtime de JavaScript.

\`\`\`sh
bun run build   # compila para ${ctx.platforms.join(", ")}
bun run start   # compila e roda no host
\`\`\`

- \`src/main.ts\` — a entry, declarada em \`ts-native.json\`.
- \`ts-native.json\` — nome, molde, entry, plataformas e artefato do projeto.
- o compilador entra por dependencia (\`@meedwire/ts-native\`);
  nao ha toolchain dentro deste projeto.
`;
}

function gitignore(): string {
  return `node_modules
dist
artifacts
`;
}

export const libTemplate: ProjectTemplate = {
  kind: "lib",
  entry: "src/main.ts",
  files(ctx) {
    return {
      "src/main.ts": mainTs(ctx),
      "src/native-env.d.ts": nativeEnvDts(),
      "tsconfig.json": tsconfigJson(),
      ".gitignore": gitignore(),
      "README.md": readme(ctx),
    };
  },
  dependencies() {
    return {};
  },
  devDependencies(ctx) {
    // Os dois para o editor e o `bunx tsc`.
    return { "@meedwire/ts-native-types": ctx.dependencyOn("@meedwire/ts-native-types"), typescript: "^6" };
  },
  scripts() {
    return {
      build: "ts-native build",
      start: "ts-native run",
    };
  },
  manifestExtras() {
    return { artifact: "executable" };
  },
};
