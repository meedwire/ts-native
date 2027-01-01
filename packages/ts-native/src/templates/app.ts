import type { ProjectTemplate, TemplateContext } from "./types.ts";

// Molde "app": uma tela em ts-native-ui. O `ui.tsx` importa `ts-native-ui`; `ts-native-ui-app` e quem monta o programa do app, e o compilador so
// o acha pelas dependencias do projeto.

const UI_TSX = `import { signal, type Signal, type UINode } from "@meedwire/ts-native-ui";
import "./app.css";

// O estado da tela. Quem le um \`Signal\` e refeito quando ele muda: posto direto no
// JSX, so aquele texto; lido com \`.get()\` no corpo de um componente, o componente.
const contador: Signal<number> = signal(0);

function contar(): void {
  contador.set(contador.get() + 1);
}

function zerar(): void {
  contador.set(0);
}

export default function App(): UINode {
  return (
    <div id="app">
      <div className="cartao">
        <div className="rotulo">toques</div>
        <div className="numero">{contador}</div>
        <div className="acoes">
          <div className="botao" onClick={contar}>Contar</div>
          <div className="botao botao-apagado" onClick={zerar}>Zerar</div>
        </div>
      </div>
      <div className="rodape">TypeScript compilado para binario nativo</div>
    </div>
  );
}
`;

const APP_CSS = `/* Fonte do sistema: sem @font-face, sem asset de fonte para empacotar. */

#app {
    width: 100vw;
    height: 100vh;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 24px;
    box-sizing: border-box;
    padding: 32px;
    background-color: #0F172A;
    font-family: sans-serif;
}

.cartao {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 20px;
    width: 320px;
    box-sizing: border-box;
    padding: 32px;
    border-radius: 20px;
    background-color: #1E293B;
}

.rotulo {
    font-size: 14px;
    line-height: 18px;
    text-align: center;
    color: #94A3B8;
}

.numero {
    font-size: 64px;
    line-height: 72px;
    text-align: center;
    color: #F8FAFC;
}

.acoes {
    display: flex;
    flex-direction: row;
    justify-content: center;
    gap: 12px;
}

.botao {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 122px;
    height: 44px;
    box-sizing: border-box;
    border-radius: 12px;
    background-color: #38BDF8;
    color: #0F172A;
    font-size: 16px;
    line-height: 20px;
}

.botao-apagado {
    background-color: #334155;
    color: #E2E8F0;
}

.rodape {
    font-size: 13px;
    line-height: 18px;
    text-align: center;
    color: #64748B;
}
`;

// Tudo o que um app precisa (JSX, tipos, CSS) vem daqui.
// `native-app/globals`: `localStorage` e `sessionStorage` para o editor.
const TSCONFIG_JSON = `{
  "extends": "@meedwire/ts-native-ui/app.tsconfig.json",
  "compilerOptions": { "types": ["app", "@meedwire/native-app/globals"] }
}
`;

const GITIGNORE = `node_modules/
dist/
android/local.properties
android/build/
android/.gradle/
android/app/build/
android/app/.cxx/
`;

function readme(ctx: TemplateContext): string {
  const rodar = ctx.platforms
    .map((platform) => `    bun run ${platform.padEnd(9)}  # ts-native run --platform ${platform}`)
    .join("\n");
  return `# ${ctx.name}

Um app de UI escrito em TypeScript e compilado para binario nativo pelo
ts-native: nao ha JavaScript em tempo de execucao e nao ha toolchain dentro do
projeto. Aqui so mora codigo.

## Comandos

    bun run build      # ts-native build (as plataformas do ts-native.json)
${rodar}

## Arquivos

- \`ui.tsx\` — a tela. O \`export default\` e o ponto de entrada do app.
- \`app.css\` — o estilo. CSS de verdade, resolvido em tempo de compilacao.
- \`ts-native.json\` — o manifesto lido por \`ts-native build|run\`.

## Estado e repintura

O estado mora num \`signal\`, e quem o le e refeito quando ele muda. Posto direto
no JSX (\`{contador}\`), so aquele texto muda; lido no corpo de um componente
(\`contador.get()\`), o componente roda de novo. \`computed(() => ...)\` guarda um
valor derivado de outros.

Troque o valor, nao mude o que esta dentro dele: \`lista.set([...lista.get(), item])\`.
Um objeto alterado no lugar e o mesmo objeto, e a tela nao fica sabendo.

## O app no sistema

O \`ts-native.json\` diz como cada sistema apresenta o app: \`title\` (o nome sob o
icone), \`id\` (\`com.empresa.app\`), \`version\` e \`icon\` (um PNG quadrado, de 1024
pixels, ou um por sistema: \`{ "default": "icon.png", "windows": "outro.png" }\`).
O que o app guarda: \`localStorage\` e \`sessionStorage\`, como no navegador.
Area de transferencia: \`native-clipboard\`. Segredos:
\`native-secrets\`. Escolher arquivos: \`native-file-picker\`. Links e sair do
app: \`native-app\`.

Permissoes do Android: \`"android": { "permissions": ["android.permission.CAMERA"] }\`.
A da rede entra sozinha quando o programa usa \`fetch\` ou outra API de rede.

Quem abre a janela e do motor, e nao aparece aqui. Para mudar a propria janela,
traga uma copia para dentro do projeto (no Windows e no iOS ela e do proprio programa):

    ts-native eject --platform macos
    ts-native eject --platform android

A partir dai o projeto usa a copia.
`;
}

/** Molde "app": UI com ts-native-ui. */
export const appTemplate: ProjectTemplate = {
  kind: "app",
  entry: "ui.tsx",
  files(ctx) {
    return {
      "ui.tsx": UI_TSX,
      "app.css": APP_CSS,
      "tsconfig.json": TSCONFIG_JSON,
      ".gitignore": GITIGNORE,
      "README.md": readme(ctx),
    };
  },
  dependencies(ctx) {
    return { "@meedwire/native-app": ctx.dependencyOn("@meedwire/native-app"), "@meedwire/ts-native-ui": ctx.dependencyOn("@meedwire/ts-native-ui"), "@meedwire/ts-native-ui-app": ctx.dependencyOn("@meedwire/ts-native-ui-app") };
  },
  devDependencies() {
    // Para o editor e o `bunx tsc`. `@meedwire/ts-native` quem acrescenta e o `init`.
    return { typescript: "^6" };
  },
  scripts(ctx) {
    const out: Record<string, string> = { build: "ts-native build" };
    for (const platform of ctx.platforms) {
      out[platform] = `ts-native run --platform ${platform}`;
    }
    return out;
  },
};
