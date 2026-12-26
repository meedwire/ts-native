import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene, ntuiInputGetValue } from "@meedwire/ts-native-ui-test/scene-api";
import { FONT_ATLAS_SANS_SERIF } from "../../../packages/ts-native-ui-engine/src/text/generated/font-atlas-sans-serif.ts";

// CURSOR, SELECAO E CLIQUE num campo de SENHA caem sobre os pontos DESENHADOS. Achado do app de pedidos: o cursor ficava varios px a direita
// do ultimo ponto, porque a medida do marcador U+2022 usava o avanco do asterisco enquanto o desenho usa o avanco do PROPRIO glifo do atlas.
// O avanco esperado vem do atlas (o lado do DESENHO), nao da medida: se os dois divergirem, esta fixture falha.
function bulletAdvance(fontSize: number): number {
  const glyphs = FONT_ATLAS_SANS_SERIF.glyphs;
  let i = 0;
  while (i + 9 < glyphs.length) {
    if (glyphs[i] === 8226) return ((glyphs[i + 9] ?? 0) * fontSize) / FONT_ATLAS_SANS_SERIF.baseSizePx;
    i += 10;
  }
  return 0;
}
const ADV = bulletAdvance(14);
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
