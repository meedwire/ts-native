# Testar a interface

Defeito visto na janela vira primeiro um teste sem janela que falha. Abrir o app é o último recurso, e captura de tela não é aceite.

## 1. Os quatro juízes

| Juiz | Pergunta que responde | Comando | Tempo |
| --- | --- | --- | --- |
| Cena (`describeScene`) | Esta tela tem estas caixas, textos, pinturas e reações? | `bun run test:ui [-- parte do id]` | ~10 s |
| Tela alterada = tela nova | Depois destas ações, algo ficou para trás? | `bun test --preload ./scripts/dev/bun-engine-preload.ts examples/ts-native-ui-example/tests/labs.test.ts` | segundos a minutos |
| Chrome | O exemplo é igual à web, caixa por caixa e em cor? | `bun run test:ui-chrome [exemplo[/tela]]` | ~95 s, tudo |
| Nativo | Compilado, imprime o mesmo que no Bun? | `bun run check:ui [-- parte do id] [--all]` | minutos |

Os três primeiros rodam o motor no Bun, sem compilar. **Verde no Bun não substitui o nativo**: só o nativo vê defeito do compilador. As fixtures que
divergem por semântica legítima ficam em `scripts/dev/bun-engine-native-only.json`, com o motivo; se uma volta a passar, o teste avisa.

Ordem de trabalho: menor caso em cena que falha → correção → `test:ui` → `test:ui-chrome` se mexeu em aparência → `check:ui` no fim do marco.

## 2. Uma cena

```tsx
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { signal } from "@meedwire/ts-native-ui";
import { describeScene, fixture } from "@meedwire/ts-native-ui-test/scene-api";

const count = signal(0);

describeScene("contador", (scene) => {
  scene.env({ viewport: { width: 360, height: 800, density: 3 } });
  scene.assets({ "foto.png": fixture.image({ width: 64, height: 64, fill: "#c46a2b" }) });
  scene.root(() => <button id="mais" onClick={() => count.set(count.get() + 1)}>{count.get()}</button>);
  scene.css(`#mais { width: 120px; height: 44px; background: #1d4ed8; }`);

  scene.expectLayout("#mais").toMatchBox({ x: 0, y: 0, width: 120, height: 44 });
  scene.action("toque", (action) => {
    action.click("#mais");
    action.expectText("#mais").toHaveLines([{ text: "1" }]);
    action.expectWorkToRespect({ written: 0, arranged: 1 });
  });
});
```

Uma cena tem **uma** página, viva do começo ao fim, no motor de verdade: cada ação muda a que está lá, como no aparelho. `scene-page.ts` é a ponte; não há
imitação de motor nem de evento. O estado que a cena muda mora no módulo.

Para testar um app inteiro, `ts-native-ui-test/scene-api` também exporta `ScenePage`, `sceneNodesWritten` e `sceneBoxesArranged` (o trabalho feito até agora,
para medir por diferença) e os tipos `SceneElement` e `SceneBox`.

**Preparo:** `env` (`viewport`, `platform`, `inset`, `tolerance`, `renderMode`), `fonts`, `assets`, `css`, e `root(() => JSX)` ou `html(texto)`.

**Ações**, todas pelo caminho do host: `click`, `press`, `release`, `drag`, `hover`, `pointerLeave`, `scroll`, `type`, `paste`, `undo`, `colorScheme("dark" | "light")`, `key`, `keyWithModifiers`,
`finger(passo, alvo, id?)`, `advanceTime(ms)`. `press`, `release`, `drag` e `hover` são o mouse; `finger("down" | "move" | "up" | "cancel", alvo, id)` é um dedo
da tela de toque, e `id` separa dois. `hover` depois de `press` move o mouse apertado. Alvo é um seletor que casa com um elemento só, ou um ponto. O relógio só anda com `advanceTime`: animação e arremesso são exatos.

No `<textarea>`, `key(NTUI_INPUT_KEY_UP)` e `key(NTUI_INPUT_KEY_DOWN)` andam de linha, e `type`/`paste` com `\n` inserem quebras. Em `scene.html()`, o
`<textarea>` aceita `rows`, `cols`, `placeholder` e o texto dentro.

**Perguntas:**

| Pergunta | O que confere |
| --- | --- |
| `expectLayout(sel).toMatchBox` | Caixa em px da janela |
| `expectOpenedLink(address)` | O último endereço que um `<a>` abriu fora do app (`""` = nenhum); um caminho do app vai para as rotas |
| `expectComputedStyle(sel).toMatch` / `toMatchText` | Valor calculado, em número ou em texto CSS |
| `expectText(sel).toHaveLines` | Linhas, e trechos de cada linha com cor, tamanho e peso. Cada linha precisa de `text` |
| `expectPaint().toContainCommands` / `notToContainCommands` | O que foi pintado: `op`, cor, caixa, raio, imagem. Diga a caixa sempre que a posição importar |
| `expectHitTest(ponto).toBe` | Quem recebe o toque |
| `expectDispatch`, `expectTransaction` | Que handler rodou, em quem, quantas mudanças |
| `expectWorkToRespect({ written, arranged })` | **Custo**: nós escritos e caixas arrumadas pela ação. É assim que se trava desempenho, nunca por tempo |
| `expectPerformance().toRespect` | Elementos, desenhos e envios de imagem |
| `expectMoving(bool)` | Há transição ou animação em curso |
| `expectFailure(nome, run).toContain` | Uma cena que tem de falhar, com este texto |

**Pixels**, pelo modelo do programa da GPU (`raster.ts`): `renderPixels()`, `expectPixel(x, y).toBeColor`, `expectRegion(sel ou caixa).toHaveAverageColor` /
`toHaveGradient` / `toBeTransformedBox` / `toMatchReference`, `expectElement(sel).toBePainted`.

**Roteiro**, um verbo por linha, com `scene.script(nome, texto)`: `size l a`, `tap x y`, `taptext parte`, `tapexact texto`, `hover x y`, `wheel x y dx dy`, `type texto`, `advance ms`,
`frame`, `expect pixel x y cor [tolerância]`, `expect painted|blank|color`, `expect text parte`.

Fixture nova: `fixtures/checks/ts-native-ui/<nome>.tsx`, registrada em `feature-matrix.json` com `mode: run`; entra sozinha nos dois ciclos.

## 3. Tela alterada igual à tela feita do zero

`box-tree/as-new.ts` faz numa página o que uma pessoa faria (tocar, segurar, rolar, arremessar, digitar, mudar o tamanho, trocar de página) e, depois de cada
ação, monta a mesma página do zero no mesmo estado e compara nós, textos, quads e o alvo do toque em 420 pontos. `firstDifference(site, acts(semente, n))`
devolve `undefined` ou **a menor sequência que ainda falha**, em palavras. É o juiz do que é incremental: todo defeito de "não atualizou" aparece aqui.

- `examples/ts-native-ui-example/tests/labs.test.ts` e `pages.test.ts`, no Bun (`LAB_RUNS`, `LAB_FROM`, `PAGE`).
- `labs-native.tsx` e `run-native.ts [vezes] [semente] [páginas]`, compilado.
- O estado precisa morar no módulo: o que nasce no componente nasce de novo na segunda tela.

Situação nova que o app possa ter vira página de laboratório do exemplo, e o conferidor passa a cobri-la.

## 4. Os exemplos contra o Chrome

`fixtures/screens/<nome>/screens.json`: `entry`, `viewport` e `screens` (`name`, `route`, `viewport`, `steps`). Um passo é `tap`, `tapText`, `tapAt`, `type`, `scroll`, `see` ou `no`. A cada
passo, `scripts/ui-chrome.ts` monta no Chrome os mesmos elementos com o mesmo CSS e compara a caixa de cada um e a cor média de cada ladrilho de 16 px.

`--png=pasta` guarda as imagens dos dois lados; `--gpu` desenha também na GPU do Mac e pede a mesma imagem; `--update` grava em
`scripts/ui-chrome.known.json` o que está diferente agora. Entrada nova nesse arquivo é retrocesso e pede motivo.
Com a máquina carregada, a foto do Chrome pode sair antes de ele pintar tudo. Quando as cores diferem, só a foto dele é repetida (até 4 vezes); a do motor não, então defeito do motor continua
acusado. A linha `late` diz a tela, e o resumo conta quantas foram.

A régua de CSS (`fixtures/screens/css-conformance`, 239 casos) usa valores medidos no Chrome e roda em `test:ui`.

## 5. Num sistema de verdade

```bash
bun run scripts/run-example.ts --example=ts-native-ui-example --shot=a.png --size=400x800 "wait 300" "click 40 60"
```

No Mac, `--shot` abre a janela fora da tela e sem foco. Android e Windows: `--platform`. Ver `documentation/skills/run-example-apps/SKILL.md`.

## 6. Regras

- Não chamar handler de componente nem escrever resultado à mão.
- Não afrouxar a pergunta para passar; não mudar o app de exemplo para desviar de defeito.
- `tolerance` só para arredondamento fracionário.
- Mudou a API de cena: este documento e `scene-types.ts` na mesma alteração.
