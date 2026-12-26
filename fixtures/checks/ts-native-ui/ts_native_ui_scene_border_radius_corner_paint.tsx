import { console } from "native:console";
import type { UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// R6: `border-radius` com 4 valores (um por canto) precisa pintar o FUNDO da caixa.
// Hoje o comando empacotado sai com kind NONE e cor vazia: o host nao desenha nada.
function App(): UINode {
  return (
    <div id="screen">
      <div id="mix" className="card" />
      <div id="single" className="card" />
    </div>
  );
}

describeScene("BorderRadiusCornerPaint", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 300, height: 300, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0,
  });

  scene.root(() => App());
  scene.css(`
    #screen { display: block; width: 300px; height: 300px; background-color: #101010; }
    .card { display: block; height: 100px; }
    #mix { width: 150px; border-radius: 10px 30px 10px 30px; background-color: #4caf50; }
    #single { width: 150px; border-radius: 20px; background-color: #ff5722; }
  `);

  scene.expectLayout("#mix").toMatchBox({ x: 0, y: 0, width: 150, height: 100 });
  scene.expectLayout("#single").toMatchBox({ x: 0, y: 100, width: 150, height: 100 });
  // Controle: raio uniforme pinta o fundo pelo caminho logico (box).
  scene.expectPaint().toContainCommands([
    { op: "drawRoundedRect", selector: "#single", color: "#ff5722", x: 0, y: 100, width: 150, height: 100 },
  ]);
});
console.log("TS_NATIVE_UI_SCENE_BORDER_RADIUS_CORNER_PAINT_DONE");
