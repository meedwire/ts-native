import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// css-scrollbars-1 (W3C) inteiro: `scrollbar-color` e `scrollbar-width`.
//
// `scrollbar-color: <thumb> <track>` — duas cores, THUMB PRIMEIRO. Inverter a ordem
// e o erro classico, e passa despercebido porque a barra continua aparecendo, so que
// com as cores trocadas.
//
// Estados cobertos:
//   #custom  -> as duas cores declaradas valem;
//   #padrao  -> sem a propriedade, o cinza do motor, sem trilho;
//   #auto    -> `scrollbar-color: auto` e o valor INICIAL do W3C, NAO uma cor —
//               tem que cair no default, nao pintar a barra com a palavra "auto";
//   #thin    -> `scrollbar-width: thin` estreita a barra E convive com a cor;
//   #none    -> `scrollbar-width: none` nao desenha NADA (assercao de ausencia).
describeScene("SceneScrollbarColorW3C", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 300, height: 420, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0.5,
  });

  scene.css(`
    #root { display: block; width: 300px; height: 420px; background-color: #050505; }

    .scroller { display: block; width: 100px; height: 80px; overflow-y: auto;
                background-color: #111111; }
    .tall { display: block; width: 60px; height: 200px; background-color: #333333; }

    /* thumb = vermelho opaco, track = verde opaco. */
    #custom { scrollbar-color: #ff0000 #00ff00; }

    /* valor inicial do W3C: NAO e cor. */
    #auto { scrollbar-color: auto; }

    /* #padrao nao declara nada de proposito. */

    /* largura e cor tem que valer JUNTAS. */
    #thin { scrollbar-width: thin; scrollbar-color: #ffff00 #0000ff; }

    /* a cor esta declarada de proposito: mesmo assim nada pode ser desenhado. */
    #none { scrollbar-width: none; scrollbar-color: #ff00ff #00ffff; }
  `);

  scene.root(() => (
    <div id="root">
      <div id="custom" className="scroller">
        <div className="tall" />
      </div>
      <div id="padrao" className="scroller">
        <div className="tall" />
      </div>
      <div id="auto" className="scroller">
        <div className="tall" />
      </div>
      <div id="thin" className="scroller">
        <div className="tall" />
      </div>
      <div id="none" className="scroller">
        <div className="tall" />
      </div>
    </div>
  ));

  // Parada, nenhuma caixa mostra barra: ela aparece ao rolar e some depois (`Screen.fadeBars`).
  scene.expectPaint().notToContainCommands([
    { op: "drawRoundedRect", color: "#ff0000" },
    { op: "drawRoundedRect", color: "#00ff00" },
    { op: "drawRoundedRect", color: "#808080a0" },
    { op: "drawRoundedRect", color: "#ffff00" },
  ]);

  // Geometria: 4px de largura e 2px de folga em volta (x = 100 - 2 - 4 = 94), pontas redondas; sobram 76 de comprimento.
  // O polegar pede 76 * 80 / 200 = 30,4 e fica no minimo, 32; rolada 30 de 120, ele desce (76 - 32) * 30 / 120 = 11.

  // [#custom] as DUAS cores declaradas valem, com o thumb lendo o PRIMEIRO valor.
  scene.action("rola-custom", action => {
    action.scroll("#custom", { deltaY: 30 });
    action.expectPaint().toContainCommands([
      { op: "drawRoundedRect", x: 94, y: 2, width: 4, height: 76, color: "#00ff00" },
      { op: "drawRoundedRect", x: 94, y: 13, width: 4, height: 32, color: "#ff0000" },
    ]);
  });

  // [#padrao] sem a propriedade: so o polegar, no cinza do motor.
  scene.action("rola-padrao", action => {
    action.scroll("#padrao", { deltaY: 30 });
    action.expectPaint().toContainCommands([
      { op: "drawRoundedRect", x: 94, y: 93, width: 4, height: 32, color: "#808080a0" },
    ]);
  });

  // [#auto] `auto` cai no default, e nao vira a string "auto" como cor.
  scene.action("rola-auto", action => {
    action.scroll("#auto", { deltaY: 30 });
    action.expectPaint().toContainCommands([
      { op: "drawRoundedRect", x: 94, y: 173, width: 4, height: 32, color: "#808080a0" },
    ]);
  });

  // [#thin] 3px em vez de 4 (x = 100 - 2 - 3 = 95), e as cores continuam valendo.
  scene.action("rola-thin", action => {
    action.scroll("#thin", { deltaY: 30 });
    action.expectPaint().toContainCommands([
      { op: "drawRoundedRect", x: 95, y: 242, width: 3, height: 76, color: "#0000ff" },
      { op: "drawRoundedRect", x: 95, y: 253, width: 3, height: 32, color: "#ffff00" },
    ]);
  });

  // [#none] NADA, mesmo rolando: as cores estao declaradas justamente para provar que `none` vence.
  scene.action("rola-none", action => {
    action.scroll("#none", { deltaY: 30 });
    action.expectPaint().notToContainCommands([
      { op: "drawRoundedRect", color: "#00ffff" },
      { op: "drawRoundedRect", color: "#ff00ff" },
    ]);
  });
});

console.log("SCENE_SCROLLBAR_COLOR_W3C_DONE");
