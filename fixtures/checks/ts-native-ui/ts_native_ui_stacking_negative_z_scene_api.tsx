import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// z-index NEGATIVO pela API de cena (.tsx -> compile -> lower -> emit -> createScene -> layout/paint/hit): #neg e filho
// absoluto z:-1 de #mid (estatico) dentro do contexto #ctx. Ele pinta DEPOIS do fundo de #ctx e ANTES do fluxo (#mid), e o
// toque na faixa de #neg que #mid nao cobre cai em #neg, nao em #ctx.
describeScene("StackingNegativeZSceneApi", (scene) => {
  scene.root(() => (
    <div id="shell">
      <div id="ctx">
        <div id="mid"><div id="neg" /></div>
      </div>
    </div>
  ));

  scene.css(`
    #shell { width: 200px; height: 200px; }
    #ctx { position: relative; z-index: 0; width: 200px; height: 200px; background-color: #ffff00; }
    #mid { width: 100px; height: 100px; background-color: #00ff00; }
    #neg { position: absolute; z-index: -1; top: 0px; left: 0px; width: 50px; height: 150px; background-color: #ff0000; }
  `);

  scene.expectLayoutToMatchBox("#neg", { x: 0, y: 0, width: 50, height: 150 });
  // acima de #ctx, abaixo de #mid
  scene.expectHitTestToBe({ x: 20, y: 120 }, "#neg");
  scene.expectHitTestToBe({ x: 20, y: 50 }, "#mid");
  scene.expectHitTestToBe({ x: 120, y: 120 }, "#ctx");
  scene.expectPaintToContainCommands([
    { op: "drawRect", color: "#ffff00" },
    { op: "drawRect", color: "#ff0000" },
    { op: "drawRect", color: "#00ff00" },
  ]);
});

console.log("TS_NATIVE_UI_STACKING_NEGATIVE_Z_SCENE_API_DONE");
