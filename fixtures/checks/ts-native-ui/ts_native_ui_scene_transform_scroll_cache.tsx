import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// `transform` dentro de um container de rolagem (CSS Transforms 1, 2D). O que esta fixture prova:
//  - o layout NAO muda (a caixa transformada continua ocupando a posicao do fluxo);
//  - o hit-test usa a inversa da matriz: o ponto cai na caixa PINTADA, nao na do layout;
//  - o clip de overflow do scroller vale para o filho transformado (o toque fora do scroller nao chega nele);
//  - depois de rolar, o indice de toque e refeito a partir do estado canonico e a matriz anda junto
//    (a rolagem retida so translada; o indice e refeito antes de resolver um toque).
describeScene("SceneTransformScrollCache", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 300, height: 200, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0.5,
  });

  scene.css(`
    #root { display: block; width: 300px; height: 200px; background-color: #050505; }
    #sc { display: block; width: 200px; height: 100px; overflow-y: auto; background-color: #111111; }
    .row { display: block; width: 180px; height: 40px; flex-shrink: 0; background-color: #333333; }
    #r2 { transform: translateX(100px); background-color: #aa3333; }
    #r3 { transform: scale(0.5); transform-origin: 0 0; background-color: #33aa33; }
  `);

  scene.root(() => (
    <div id="root">
      <div id="sc">
        <div id="r1" className="row" />
        <div id="r2" className="row" />
        <div id="r3" className="row" />
        <div id="r4" className="row" />
      </div>
    </div>
  ));

  // O layout nao e afetado pela transformacao.
  scene.expectLayout("#r2").toMatchBox({ x: 0, y: 40, width: 180, height: 40 });
  scene.expectLayout("#r3").toMatchBox({ x: 0, y: 80, width: 180, height: 40 });

  // #r2 pintado em x 100..280 (y 40..80): dentro do scroller (x < 200) e fora da caixa do layout (x > 180).
  scene.expectHitTestToBe({ x: 190, y: 60 }, "#r2");
  // dentro do layout, ainda coberto pela caixa pintada
  scene.expectHitTestToBe({ x: 120, y: 60 }, "#r2");
  // dentro da caixa do layout mas FORA da pintada (a pintada comeca em x = 100)
  scene.expectHitTestToBe({ x: 50, y: 60 }, "#sc");
  // dentro da caixa pintada mas FORA do clip do scroller (x >= 200): nao chega ao filho
  scene.expectHitTestToBe({ x: 250, y: 60 }, "#root");
  // #r3 encolhido a 90x20 a partir do canto (0, 80): o ponto (50, 90) cai nele, (120, 90) so na caixa do layout
  scene.expectHitTestToBe({ x: 50, y: 90 }, "#r3");
  scene.expectHitTestToBe({ x: 120, y: 90 }, "#sc");

  scene.action("rolar o container 30px", action => {
    action.scroll("#sc", { deltaY: 30 });
    // o layout andou, a matriz foi junto
    action.expectLayout("#r2").toMatchBox({ x: 0, y: 10, width: 180, height: 40 });
    action.expectHitTestToBe({ x: 190, y: 30 }, "#r2");
    action.expectHitTestToBe({ x: 190, y: 60 }, "#sc");
    action.expectHitTestToBe({ x: 50, y: 30 }, "#sc");
    // #r3 agora em y 50..90 no layout, pintado 90x20 em (0, 50)
    action.expectHitTestToBe({ x: 50, y: 60 }, "#r3");
    action.expectHitTestToBe({ x: 120, y: 60 }, "#sc");
  });
});

console.log("SCENE_TRANSFORM_SCROLL_CACHE_DONE");
