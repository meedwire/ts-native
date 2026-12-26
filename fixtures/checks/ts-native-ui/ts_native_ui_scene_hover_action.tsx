import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// Acao de cena `hover/pointerLeave/press/release`: o mesmo caminho do host (fases 4/5 e
// 0/2/3 de `ntui_handle_touch`) pelo pacote de teste de cena, sem chamar handler a mao.
describeScene("PointerStateScene", scene => {
  scene.env({
    platform: "macos",
    viewport: { width: 200, height: 120, density: 1 },
    backend: "software-reference",
    inset: 0,
    renderMode: "incremental",
  });

  scene.css(`
    #tela { width: 200px; height: 120px; background-color: #f1f0ee; }
    #a { width: 100px; height: 40px; background-color: #ffffff; }
    #a:hover { background-color: #111111; }
    #a:active { background-color: #ff0000; }
  `);

  scene.root(() => (
    <div id="tela">
      <div id="a" />
    </div>
  ));

  scene.expectPaint().toContainCommands([{ op: "drawRect", selector: "#a", color: "#ffffff" }]);

  scene.action("hover", action => {
    action.hover("#a");
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#a", color: "#111111" }]);
  });

  scene.action("press", action => {
    action.press("#a");
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#a", color: "#ff0000" }]);
  });

  scene.action("release", action => {
    action.release();
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#a", color: "#111111" }]);
  });

  scene.action("sair", action => {
    action.pointerLeave();
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#a", color: "#ffffff" }]);
  });
});

console.log("TS_NATIVE_UI_SCENE_HOVER_ACTION_DONE");
