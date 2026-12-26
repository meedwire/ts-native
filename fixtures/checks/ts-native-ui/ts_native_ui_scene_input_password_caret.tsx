import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene, ntuiInputGetValue } from "@meedwire/ts-native-ui-test/scene-api";

// CURSOR, SELECAO E CLIQUE num campo de SENHA caem sobre os pontos DESENHADOS. Achado do app de pedidos: o cursor ficava varios px a direita
// do ultimo ponto, porque a medida do marcador U+2022 usava o avanco do asterisco enquanto o desenho usa o avanco do PROPRIO glifo do atlas.
// O avanco esperado vem da fonte (Roboto: U+2022 tem 695/2048 em), nao da medida: se os dois divergirem, esta fixture falha.
const ADV = (14 * 695) / 2048;
const PAD = 10;

describeScene("SceneInputPasswordCaret", scene => {
  scene.env({ platform: "macos", viewport: { width: 300, height: 120, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0.08 });
  scene.css(`
    #root { display: block; width: 300px; height: 120px; background-color: #050505; }
    .campo { display: block; width: 280px; height: 32px; padding: 0 0 0 ${PAD}px; border: 0; background-color: #ffffff; color: #101010; font-size: 14px; caret-color: #ff0000; }
  `);
  scene.root(() => (
    <div id="root">
      <input id="s" className="campo" type="password" />
    </div>
  ));

  scene.action("o cursor para depois do ultimo ponto", action => {
    action.click("#s");
    action.type("abc");
    action.expectPaint().toContainCommands([
      { op: "drawText", selector: "#s", text: "•••" },
      { op: "drawRect", color: "#ff0000", x: PAD + 3 * ADV, width: 1 },
    ]);
  });
  scene.action("clicar entre o 1o e o 2o ponto poe o cursor ali", action => {
    action.click({ x: PAD + 1.2 * ADV, y: 16 });
    action.type("Z");
    action.expectPaint().toContainCommands([
      { op: "drawText", selector: "#s", text: "••••" },
      { op: "drawRect", color: "#ff0000", x: PAD + 2 * ADV, width: 1 },
    ]);
    if (ntuiInputGetValue("#s") !== "aZbc") throw new Error("valor depois do clique no meio: " + ntuiInputGetValue("#s"));
  });
  scene.action("a selecao cobre os pontos selecionados", action => {
    action.drag({ x: PAD + ADV, y: 16 }, { x: PAD + 3 * ADV, y: 16 });
    action.expectPaint().toContainCommands([{ op: "drawRect", color: "#3390ff59", x: PAD + ADV, width: 2 * ADV }]);
  });
});

console.log("SCENE_INPUT_PASSWORD_CARET_DONE");
