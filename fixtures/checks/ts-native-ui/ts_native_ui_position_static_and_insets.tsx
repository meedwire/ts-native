import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// CSS Position 3 §4: posicao estatica de um absoluto (onde estaria no fluxo) quando o eixo tem `auto`, e os
// insets `bottom`/`right` sem o oposto com altura/largura `auto` (a caixa e medida e DEPOIS posicionada).
describeScene("PositionAbsoluteStaticPosition", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 300, density: 1 }, backend: "software-reference" });
  scene.html(`
    <div id="p">
      <div id="a"></div>
      <div id="abs-none"></div>
      <div id="abs-top-only"></div>
      <div id="abs-left-only"></div>
      <div id="b"></div>
    </div>
  `);
  scene.css(`
    #p { position: relative; width: 200px; height: 150px; margin: 10px; padding: 4px; }
    #a { height: 30px; }
    #b { height: 30px; }
    #abs-none { position: absolute; width: 20px; height: 10px; }
    #abs-top-only { position: absolute; top: 90px; width: 20px; height: 10px; }
    #abs-left-only { position: absolute; left: 50px; width: 20px; height: 10px; }
  `);
  // #p em (10,10), padding 4 => conteudo em (14,14); #a ocupa 14..44
  scene.expectLayout("#b").toMatchBox({ x: 14, y: 44, width: 200, height: 30 });
  // sem nenhum offset: a posicao estatica e o ponto do fluxo onde ele estaria (depois de #a, antes de #b)
  scene.expectLayout("#abs-none").toMatchBox({ x: 14, y: 44, width: 20, height: 10 });
  // so `top`: o eixo horizontal continua estatico
  scene.expectLayout("#abs-top-only").toMatchBox({ x: 14, y: 10 + 90, width: 20, height: 10 });
  // so `left`: o eixo vertical continua estatico (44, o mesmo ponto do fluxo)
  scene.expectLayout("#abs-left-only").toMatchBox({ x: 10 + 50, y: 44, width: 20, height: 10 });
});

describeScene("PositionAbsoluteBottomRightAuto", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 300, density: 1 }, backend: "software-reference" });
  scene.html(`
    <div id="p">
      <div id="abs-bottom"><div id="bb"></div></div>
      <div id="abs-right"><div id="rr"></div></div>
      <div id="abs-auto"></div>
    </div>
  `);
  scene.css(`
    #p { position: relative; width: 200px; height: 100px; margin: 10px; }
    #abs-bottom { position: absolute; bottom: 5px; left: 0; width: 30px; }
    #bb { height: 20px; }
    #abs-right { position: absolute; top: 0; right: 7px; }
    #rr { width: 40px; height: 10px; }
    #abs-auto { position: absolute; inset: auto; width: 10px; height: 10px; }
  `);
  // altura auto = 20 (o filho): a base fica a 5px do fundo do padding box (10 + 100)
  scene.expectLayout("#abs-bottom").toMatchBox({ x: 10, y: 10 + 100 - 5 - 20, width: 30, height: 20 });
  // largura auto = 40 (shrink-to-fit): a direita fica a 7px do lado direito (10 + 200)
  scene.expectLayout("#abs-right").toMatchBox({ x: 10 + 200 - 7 - 40, y: 10, width: 40, height: 10 });
  // `inset: auto` e tudo auto: posicao estatica (0 de altura de fluxo antes dele, #p comeca em 10,10)
  scene.expectLayout("#abs-auto").toMatchBox({ x: 10, y: 10, width: 10, height: 10 });
});

// O conteudo absoluto aumenta a area rolavel do contenedor (CSS Overflow 3: scrollable overflow).
describeScene("PositionAbsoluteExtendsScrollArea", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 300, density: 1 }, backend: "software-reference" });
  scene.html(`<div id="sc"><div id="abs"></div></div>`);
  scene.css(`
    #sc { position: relative; width: 100px; height: 100px; overflow-y: auto; }
    #abs { position: absolute; top: 250px; left: 0; width: 20px; height: 50px; background-color: #ff0000; }
  `);
  scene.action("rolar ate o fim", action => {
    action.scroll("#sc", { deltaY: 1000 });
    // area rolavel = 300 (250 + 50); janela 100 => scrollTop maximo 200
    action.expectLayout("#abs").toMatchBox({ x: 0, y: 50, width: 20, height: 50 });
  });
});

console.log("TS_NATIVE_UI_POSITION_STATIC_AND_INSETS_DONE");
