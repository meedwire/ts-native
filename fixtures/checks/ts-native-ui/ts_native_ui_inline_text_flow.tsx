import { console } from "native:console";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// CONTEXTO DE FORMATACAO INLINE, texto + span (CSS 2.1 9.2.1.1, 9.4.2 e 10.8; KNOWN_ISSUES 313 etapa b): texto e `span`
// dividem as MESMAS linhas, a quebra e por palavra atravessando os spans, a caixa do span e a area de conteudo da fonte
// (a uniao dos fragmentos quando quebra) e o texto muda de linha quando o conteudo reativo de um span cresce. Valores
// medidos no Chrome com a mesma Roboto (casos `inline-*` da regua `fixtures/screens/css-conformance`). Roda em `scratch` e em
// `incremental` (reuso e relayout retidos): a segunda renderizacao tem que dar a mesma geometria da primeira.
function inlineTextFlow(mode: "scratch" | "incremental"): void {
  describeScene("InlineTextFlow_" + mode, scene => {
    scene.env({
      platform: "android",
      viewport: { width: 300, height: 400, density: 1 },
      backend: "software-reference",
      renderMode: mode,
      inset: 0,
      tolerance: 0.02,
    });

    const label = signal<string>("big");
    const grow = (): void => { label.set("big words that wrap"); };
    const shrink = (): void => { label.set("big"); };

    scene.root(
      (): UINode => (
        <div id="screen">
          <div id="grow" onClick={grow} />
          <div id="shrink" onClick={shrink} />
          <div id="w">hello <span id="a">{label}</span> world</div>
          <div id="v">aa <span id="va">bb</span><br />cc</div>
        </div>
      ),
    );

    scene.css(`
      #screen { width: 300px; }
      #grow, #shrink { height: 4px; }
      #w, #v { width: 120px; font-family: Roboto; font-size: 16px; line-height: 20px; }
    `);

    scene.expectLayout("#w").toMatchBox({ x: 0, y: 8, width: 120, height: 20 });
    scene.expectLayout("#a").toMatchBox({ x: 38.688, y: 7, width: 22.219, height: 21 });
    scene.expectLayout("#v").toMatchBox({ x: 0, y: 28, width: 120, height: 40 });
    scene.expectLayout("#va").toMatchBox({ x: 21.578, y: 27, width: 18.188, height: 21 });

    scene.action("o span cresce e quebra: o bloco ganha linhas", action => {
      action.click("#grow");
      action.expectLayout("#w").toMatchBox({ x: 0, y: 8, width: 120, height: 40 });
      action.expectLayout("#a").toMatchBox({ x: 0, y: 7, width: 108.891, height: 41 });
    });

    scene.action("o span volta: o bloco encolhe", action => {
      action.click("#shrink");
      action.expectLayout("#w").toMatchBox({ x: 0, y: 8, width: 120, height: 20 });
      action.expectLayout("#a").toMatchBox({ x: 38.688, y: 7, width: 22.219, height: 21 });
    });
  });
}

inlineTextFlow("scratch");
inlineTextFlow("incremental");

console.log("TS_NATIVE_UI_INLINE_TEXT_FLOW_DONE");
