import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// REGRESSAO — tres defeitos de scroll/CSS que andavam juntos:
//
// [1] O recorte do container de rolagem usava a caixa de CONTEUDO em vez da caixa de
//     PREENCHIMENTO. Com padding no scroller, o conteudo sumia `padding-top` px antes
//     da borda de cima e `padding-bottom` px antes da de baixo — duas faixas mortas
//     onde o conteudo existe, e pintavel, e nao era desenhado.
//
// [2] Container flex com `overflow` NAO rolava: o offset nunca chegava aos filhos
//     (o layout flex posicionava em coordenadas absolutas nao-roladas e ninguem
//     descontava a rolagem ao posicionar). O estado andava ate o maxScrollY e os
//     comandos de desenho saiam identicos.
//
// [3] Lista de seletores CSS truncada em 4: `#a, #b, #c, #d, #e { ... }` descartava o
//     5o em diante em silencio.
describeScene("SceneScrollClipAndSelectorList", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 200, height: 200, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0.5,
  });

  scene.css(`
    #root { display: block; width: 200px; height: 200px; background-color: #050505; }

    /* [1] scroller de BLOCO com padding: o clip tem que ser a padding box. */
    #blk { display: block; width: 200px; height: 100px; padding: 10px 0 20px 0;
           box-sizing: border-box; overflow-y: auto; background-color: #111111; }

    /* [2] scroller FLEX: mesma altura util, para o golden ser comparavel. */
    #flx { display: flex; flex-direction: column; width: 200px; height: 100px;
           overflow-y: auto; background-color: #222222; }

    /* [3] CINCO seletores na mesma regra — o 5o era descartado. */
    #s1, #s2, #s3, #s4, #s5 { display: block; width: 40px; height: 20px;
                              background-color: #00ff00; }

    /* flex-shrink: 0 e obrigatorio: sem ele os filhos do scroller flex ENCOLHEM para
       caber (100/160 * 40 = 25) e nao ha transbordo para rolar. */
    .row { display: block; width: 180px; height: 40px; flex-shrink: 0; background-color: #333333; }
  `);

  scene.root(() => (
    <div id="root">
      <div id="blk">
        <div id="b1" className="row" />
        <div id="b2" className="row" />
        <div id="b3" className="row" />
        <div id="b4" className="row" />
      </div>
      <div id="flx">
        <div id="f1" className="row" />
        <div id="f2" className="row" />
        <div id="f3" className="row" />
        <div id="f4" className="row" />
      </div>
      <div id="s1" />
      <div id="s2" />
      <div id="s3" />
      <div id="s4" />
      <div id="s5" />
    </div>
  ));

  // [3] O QUINTO seletor da lista tem que valer. Sem o laco em parseRuleSelectors,
  // #s5 nasce sem `display:block`, sem largura e sem altura da regra.
  scene.expectComputedStyle("#s1").toMatch({ width: 40, height: 20, backgroundColor: "#00ff00" });
  scene.expectComputedStyle("#s4").toMatch({ width: 40, height: 20, backgroundColor: "#00ff00" });
  scene.expectComputedStyle("#s5").toMatch({ width: 40, height: 20, backgroundColor: "#00ff00" });

  // [1] O clip do scroller de bloco e a PADDING BOX: comeca no topo do elemento
  // (y=0, pois nao ha borda) e tem a altura cheia de 100, nao 100-10-20=70.
  scene.expectPaint().toContainCommands([
    { op: "clipPushRect", x: 0, y: 0, width: 200, height: 100 },
  ]);
  // A caixa de CONTEUDO (o defeito) seria 0,10 200x70. Ficar so com a linha acima nao
  // basta: sem o recorte da caixa de PREENCHIMENTO o clip do #blk sai com essa outra
  // geometria, e e ela que precisa reprovar.

  // [2] Antes de rolar, o primeiro filho do flex esta no topo do scroller.
  scene.expectLayout("#f1").toMatchBox({ x: 0, y: 100, width: 180, height: 40 });

  scene.action("rolar o container flex", action => {
    action.scroll("#flx", { deltaY: 30 });
    // O filho tem que ANDAR. Com o defeito, #f1 continuava em y=100.
    action.expectLayout("#f1").toMatchBox({ x: 0, y: 70, width: 180, height: 40 });
  });
});

console.log("SCENE_SCROLL_CLIP_AND_SELECTOR_LIST_DONE");
