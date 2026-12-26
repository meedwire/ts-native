import { console } from "native:console";
import { type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// W3C Flexbox 9.4: a altura hipotetica de um item flex sai de um layout feito com
// o tamanho principal USADO — nao com o hipotetico.
//
// Regressao real (2026-08-22, app POS): a medicao dos filhos de uma LINHA roda em
// shrink-to-fit, entao um item `flex: 1` cujo texto quebra media MENOS linhas do
// que o layout final produzia. A linha herdava a altura curta (a do icone) e o
// irmao seguinte subia, desenhando POR CIMA do texto — medido em /transactions:
// descricao terminando em y=182 com o botao comecando em y=171.
//
// O gate compara a linha com filho `flex: 1` contra a MESMA arvore com largura
// FIXA equivalente: as duas tem que ter a mesma altura.

describeScene("FlexRowUsedMainCrossSize", (scene) => {
  scene.root(() => (
    <div id="root">
      {/* referencia: coluna de texto com largura FIXA (o valor que o flex daria) */}
      <div id="ref-row" className="row">
        <div className="icon" value="T" />
        <div className="text-fixed">
          <div className="title" value="Turno" />
          <div className="desc" value="Abra e feche o turno do terminal. O fechamento traz o resumo." />
        </div>
      </div>
      {/* sob teste: a mesma coluna com flex: 1 */}
      <div id="sut-row" className="row">
        <div className="icon" value="T" />
        <div className="text-flex">
          <div className="title" value="Turno" />
          <div className="desc" value="Abra e feche o turno do terminal. O fechamento traz o resumo." />
        </div>
      </div>
    </div>
  ));

  scene.css(`
    #root { display: flex; flex-direction: column; width: 272px; }
    .row { display: flex; flex-direction: row; align-items: flex-start; gap: 16px; width: 272px; }
    .icon { width: 48px; height: 48px; font-size: 14px; line-height: 48px; }
    .text-fixed { width: 208px; display: flex; flex-direction: column; }
    .text-flex { flex: 1; display: flex; flex-direction: column; }
    .title { font-size: 20px; line-height: 26px; }
    .desc { font-size: 14px; line-height: 21px; }
  `);

  // Com o bug, a linha `flex: 1` media a altura do ICONE (48) em vez da coluna de
  // texto quebrada; a de largura fixa sempre mediu certo. As duas tem que casar.
  scene.expectComputedStyle("#ref-row").toMatch({ height: 68 });
  scene.expectComputedStyle("#sut-row").toMatch({ height: 68 });
});

console.log("TS_NATIVE_UI_FLEX_ROW_USED_MAIN_CROSS_SIZE_DONE");
