import { console } from "native:console";
import { type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// W3C: `display: none` nao gera caixa nenhuma — nao e item flex e nao recebe
// quota de espaco.
//
// Regressao real (2026-08-21, app POS): o PAI le o flex do filho por global
// (`__ntui_web_last_rendered_flex_*`), preenchido DEPOIS do return antecipado do
// `display:none`. Sem zerar, o filho oculto herdava o flex do irmao ANTERIOR:
// tres paineis com `flex: 1`, dois ocultos, dividiam a altura em TRES e o
// visivel ficava com 1/3 — o texto do cartao era esmagado e as linhas se
// sobrepunham (valor desenhado por cima da descricao).
//
// O gate compara a geometria do painel visivel COM irmaos ocultos contra a
// mesma arvore SEM irmao nenhum: tem que ser identica.

describeScene("DisplayNoneNotFlexItem", (scene) => {
  scene.root(() => (
    <div id="root">
      {/* referencia: painel unico, sem irmao */}
      <div className="col">
        <div id="ref-host" className="pane-host">
          <div id="ref1" className="line" value="UM" />
          <div id="ref2" className="line" value="DOIS" />
          <div id="ref3" className="line" value="TRES" />
        </div>
      </div>
      {/* sob teste: o mesmo painel + dois irmaos display:none */}
      <div className="col">
        <div id="sut-host" className="pane-host">
          <div id="sut1" className="line" value="UM" />
          <div id="sut2" className="line" value="DOIS" />
          <div id="sut3" className="line" value="TRES" />
        </div>
        <div className="pane-host is-off">
          <div className="line" value="oculto A" />
        </div>
        <div className="pane-host is-off">
          <div className="line" value="oculto B" />
        </div>
      </div>
    </div>
  ));

  scene.css(`
    #root { display: flex; flex-direction: row; width: 400px; height: 300px; }
    /* Hidden siblings must not create phantom gaps either. With the bug, the
       SUT reserves two 12px gaps and the visible flex item shrinks to 276px. */
    .col { flex: 1; display: flex; flex-direction: column; height: 300px; gap: 12px; }
    .pane-host { flex: 1; display: flex; flex-direction: column; }
    .is-off { display: none; }
    .line { font-size: 14px; line-height: 20px; height: 20px; }
  `);

  // Geometria, nao texto: o painel visivel tem que ter a MESMA altura com ou sem
  // os irmaos ocultos. Com o bug, os ocultos herdavam `flex: 1` do irmao anterior
  // e os tres dividiam os 300px — o visivel caia para ~100.
  scene.expectComputedStyle("#ref-host").toMatch({ height: 300 });
  scene.expectComputedStyle("#sut-host").toMatch({ height: 300 });
});

console.log("TS_NATIVE_UI_DISPLAY_NONE_NOT_FLEX_ITEM_DONE");
