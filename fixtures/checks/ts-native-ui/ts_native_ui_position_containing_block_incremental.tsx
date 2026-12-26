import { console } from "native:console";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// CSS Position 3 §3.1: o bloco contenedor de um filho absoluto e o padding box do
// ancestral posicionado mais proximo. Se SO o tamanho desse ancestral muda (o
// filho absoluto e a arvore em volta ficam iguais), o filho tem de reposicionar:
// ancorado em `right/bottom` ele acompanha a quina nova. Roda em `scratch` e em
// `incremental` (reuso/relayout retidos): a chave de reuso de layout nao pode
// ignorar o bloco contenedor.
function containingBlock(mode: "scratch" | "incremental"): void {
  describeScene("PositionContainingBlockSizeChange_" + mode, scene => {
    scene.env({
      platform: "android",
      viewport: { width: 300, height: 300, density: 1 },
      backend: "software-reference",
      renderMode: mode,
      inset: 0,
      tolerance: 0,
    });

    const grown = signal<string>("small");
    const grow = (): void => { grown.set("big"); };
    const shrink = (): void => { grown.set("small"); };

    scene.root(
      (): UINode => (
        <div id="screen">
          <div id="grow" onClick={grow} />
          <div id="shrink" onClick={shrink} />
          <div id="cb" className={grown}>
            <div id="plain">
              <div id="anchor-br" />
              <div id="anchor-pct" />
            </div>
          </div>
        </div>
      ),
    );

    scene.css(`
      #screen { width: 300px; }
      #grow { height: 10px; background-color: #aa0000; }
      #shrink { height: 10px; background-color: #00aa00; }
      #cb { position: relative; background-color: #cccccc; }
      .small { width: 100px; height: 60px; }
      .big { width: 160px; height: 90px; }
      #plain { width: 40px; height: 20px; }
      #anchor-br { position: absolute; right: 5px; bottom: 5px; width: 10px; height: 10px; background-color: #0000ff; }
      #anchor-pct { position: absolute; left: 50%; top: 50%; width: 10px; height: 10px; background-color: #ff00ff; }
    `);

    // #cb em y=20 (depois dos dois botoes de 10px). Padding box 100x60.
    scene.expectLayout("#cb").toMatchBox({ x: 0, y: 20, width: 100, height: 60 });
    scene.expectLayout("#anchor-br").toMatchBox({ x: 85, y: 65, width: 10, height: 10 });
    scene.expectLayout("#anchor-pct").toMatchBox({ x: 50, y: 50, width: 10, height: 10 });

    scene.action("cresce o ancestral posicionado", action => {
      action.click("#grow");
      action.expectLayout("#cb").toMatchBox({ x: 0, y: 20, width: 160, height: 90 });
      action.expectLayout("#anchor-br").toMatchBox({ x: 145, y: 95, width: 10, height: 10 });
      action.expectLayout("#anchor-pct").toMatchBox({ x: 80, y: 65, width: 10, height: 10 });
    });

    scene.action("encolhe de volta", action => {
      action.click("#shrink");
      action.expectLayout("#anchor-br").toMatchBox({ x: 85, y: 65, width: 10, height: 10 });
      action.expectLayout("#anchor-pct").toMatchBox({ x: 50, y: 50, width: 10, height: 10 });
    });
  });
}

containingBlock("scratch");
containingBlock("incremental");

console.log("TS_NATIVE_UI_POSITION_CONTAINING_BLOCK_INCREMENTAL_DONE");
