import { console } from "native:console";
import { signal } from "@meedwire/ts-native-ui";
import { type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// CSS Flexbox §9.4: em contêiner flex de COLUNA o eixo cruzado e o horizontal e o item de largura `auto` so preenche a linha com
// `align-self` efetivo `stretch`/`normal`; com start/center/end ele encolhe ao conteudo (fit-content). Antes so a linha (row)
// encolhia: caso `flex-column-align-self-start-shrinks` da regua. Valores: caixas de largura explicita (40) e
// texto longo que quebra na largura do contêiner (fit-content = min(max-content, disponivel) = 300). `incremental` repete tudo
// depois de uma mudanca reativa de texto (reuso e relayout retidos).
function columnCrossShrink(mode: "scratch" | "incremental"): void {
  describeScene("FlexColumnCrossShrink_" + mode, scene => {
    scene.env({
      platform: "android",
      viewport: { width: 300, height: 200, density: 1 },
      backend: "software-reference",
      renderMode: mode,
      inset: 0,
      tolerance: 0.02,
    });

    const label = signal<string>("x");
    const grow = (): void => { label.set("palavras palavras palavras palavras palavras palavras palavras palavras palavras"); };

    scene.root(
      (): UINode => (
        <div id="screen">
          <div id="grow" onClick={grow} />
          <div id="c1" className="col center"><div id="a1" className="fixed" /></div>
          <div id="c2" className="col center"><div id="a2"><div id="k2" className="fixed" /></div></div>
          <div id="c3" className="col"><div id="a3" className="end"><div id="k3" className="fixed" /></div></div>
          <div id="c4" className="col"><div id="a4"><div id="k4" className="fixed" /></div></div>
          <div id="c5" className="col"><div id="a5" className="start">{label}</div></div>
        </div>
      ),
    );

    scene.css(`
      #screen { width: 300px; }
      #grow { height: 4px; }
      .col { display: flex; flex-direction: column; width: 300px; font-family: Roboto; font-size: 16px; line-height: 20px; }
      .center { align-items: center; }
      .end { align-self: flex-end; }
      .start { align-self: flex-start; }
      .fixed { width: 40px; height: 10px; }
    `);

    scene.expectLayout("#a1").toMatchBox({ x: 130, y: 4, width: 40, height: 10 });
    scene.expectLayout("#a2").toMatchBox({ x: 130, y: 14, width: 40, height: 10 });
    scene.expectLayout("#a3").toMatchBox({ x: 260, y: 24, width: 40, height: 10 });
    scene.expectLayout("#a4").toMatchBox({ x: 0, y: 34, width: 300, height: 10 });
    scene.expectLayout("#k4").toMatchBox({ x: 0, y: 34, width: 40, height: 10 });

    scene.action("o texto longo de um item flex-start quebra na largura do contêiner", action => {
      action.click("#grow");
      action.expectLayout("#a5").toMatchBox({ x: 0, y: 44, width: 300, height: 60 });
      action.expectLayout("#a3").toMatchBox({ x: 260, y: 24, width: 40, height: 10 });
    });
  });
}

columnCrossShrink("scratch");
columnCrossShrink("incremental");
// A coluna tem 379px externos, mas só 235px entre os dois paddings.
// O texto nowrap conserva os glifos da linha inteira e recorta na caixa usada.
const summaryCss = `
  * { box-sizing: border-box; }
  #bar { display: flex; width: 411px; padding: 12px 16px; }
  #titles { display: flex; flex: 1 1 0%; min-width: 0; flex-direction: column; align-items: flex-start;
    padding: 0 96px 0 48px; gap: 2px; font-family: Roboto; font-size: 14px; line-height: 18px; }
  .line { display: flex; white-space: nowrap; overflow: hidden; max-width: 100%; }
  #short { min-width: 40px; }
  #fixed-limit { max-width: 120px; }
`;
const longLine = "Uma linha de texto muito mais comprida que o espaço disponível";
function summaryBar(): UINode {
  return (
    <div id="bar">
      <div id="titles">
        <span id="short" className="line">x</span>
        <span id="summary" className="line">{longLine}</span>
        <span id="fixed-limit" className="line">{longLine}</span>
      </div>
    </div>
  );
}

describeScene("FlexColumnNowrapMaxWidth", scene => {
  scene.env({ platform: "android", viewport: { width: 411, height: 100, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(summaryCss);
  scene.root(summaryBar);
  scene.expectLayout("#titles").toMatchBox({ x: 16, y: 12, width: 379, height: 58 });
  scene.expectLayout("#short").toMatchBox({ x: 64, y: 12, width: 40, height: 18 });
  scene.expectLayout("#summary").toMatchBox({ x: 64, y: 32, width: 235, height: 18 });
  scene.expectLayout("#fixed-limit").toMatchBox({ x: 64, y: 52, width: 120, height: 18 });
  scene.expectPaint().toContainCommands([
    { op: "clipPushRect", selector: "#summary", x: 64, y: 32, width: 235, height: 18 },
    { op: "clipPushRect", selector: "#fixed-limit", x: 64, y: 52, width: 120, height: 18 },
  ]);
});

console.log("FLEX_COLUMN_CROSS_SHRINK_DONE");
