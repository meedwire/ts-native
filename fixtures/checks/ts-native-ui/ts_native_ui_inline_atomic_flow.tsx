import { console } from "native:console";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// CONTEXTO DE FORMATACAO INLINE, caixas atomicas (CSS 2.1 9.4.2 e 10.8): filhos `inline-block` de um bloco dividem
// UMA linha, quebram quando a caixa de margem nao cabe, a altura da linha e a do strut + a das caixas
// (`vertical-align`), e o bloco CRESCE quando um filho passa a quebrar. Valores medidos no Chrome (casos
// `inline-block-*` da regua `fixtures/screens/css-conformance`). Roda em `scratch` e em `incremental` (reuso e relayout
// retidos): a segunda renderizacao tem que dar a mesma geometria da primeira.
function inlineAtomicFlow(mode: "scratch" | "incremental"): void {
  describeScene("InlineAtomicFlow_" + mode, scene => {
    scene.env({
      platform: "android",
      viewport: { width: 300, height: 300, density: 1 },
      backend: "software-reference",
      renderMode: mode,
      inset: 0,
      tolerance: 0,
    });

    const wide = signal<string>("i");
    const widen = (): void => { wide.set("i wide"); };
    const narrow = (): void => { wide.set("i"); };
    const aligned = signal<string>("i");
    const raise = (): void => { aligned.set("i up"); };
    const top = (): void => { aligned.set("i top"); };

    scene.root(
      (): UINode => (
        <div id="screen">
          <div id="widen" onClick={widen} />
          <div id="narrow" onClick={narrow} />
          <div id="raise" onClick={raise} />
          <div id="top" onClick={top} />
          <div id="w">
            <div id="a" className="i" />
            <div id="b" className={wide} />
            <div id="c" className={aligned} />
          </div>
        </div>
      ),
    );

    scene.css(`
      #screen { width: 300px; }
      #widen, #narrow, #raise, #top { height: 4px; }
      #w { width: 100px; line-height: 0; }
      .i { display: inline-block; width: 30px; height: 20px; }
      .wide { width: 50px; }
      .up { vertical-align: 10px; }
      .top { vertical-align: top; }
    `);

    // #w em y=16 (depois dos quatro botoes de 4px). Tres caixas de 30 na mesma linha de 20.
    scene.expectLayout("#w").toMatchBox({ x: 0, y: 16, width: 100, height: 20 });
    scene.expectLayout("#a").toMatchBox({ x: 0, y: 16, width: 30, height: 20 });
    scene.expectLayout("#b").toMatchBox({ x: 30, y: 16, width: 30, height: 20 });
    scene.expectLayout("#c").toMatchBox({ x: 60, y: 16, width: 30, height: 20 });

    scene.action("b alarga: c nao cabe e quebra, o bloco cresce", action => {
      action.click("#widen");
      action.expectLayout("#w").toMatchBox({ x: 0, y: 16, width: 100, height: 40 });
      action.expectLayout("#b").toMatchBox({ x: 30, y: 16, width: 50, height: 20 });
      action.expectLayout("#c").toMatchBox({ x: 0, y: 36, width: 30, height: 20 });
    });

    scene.action("b volta: c sobe para a primeira linha e o bloco encolhe", action => {
      action.click("#narrow");
      action.expectLayout("#w").toMatchBox({ x: 0, y: 16, width: 100, height: 20 });
      action.expectLayout("#c").toMatchBox({ x: 60, y: 16, width: 30, height: 20 });
    });

    scene.action("vertical-align comprimento: c sobe 10 e a linha cresce 10", action => {
      action.click("#raise");
      action.expectLayout("#w").toMatchBox({ x: 0, y: 16, width: 100, height: 30 });
      action.expectLayout("#a").toMatchBox({ x: 0, y: 26, width: 30, height: 20 });
      action.expectLayout("#c").toMatchBox({ x: 60, y: 16, width: 30, height: 20 });
    });

    scene.action("vertical-align top: c encosta no topo da linha", action => {
      action.click("#top");
      action.expectLayout("#w").toMatchBox({ x: 0, y: 16, width: 100, height: 20 });
      action.expectLayout("#c").toMatchBox({ x: 60, y: 16, width: 30, height: 20 });
    });
  });
}

inlineAtomicFlow("scratch");
inlineAtomicFlow("incremental");

console.log("TS_NATIVE_UI_INLINE_ATOMIC_FLOW_DONE");
