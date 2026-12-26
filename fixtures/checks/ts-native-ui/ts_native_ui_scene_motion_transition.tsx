import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// CSS Transitions 1 pelo relogio injetado da cena (`advanceTime`): `:hover` dispara a transicao do fundo, o valor
// intermediario sai do easing (linear aqui), a reversao parte do valor atual e, ao terminar, nenhum quadro extra e pedido.
describeScene("MotionTransitionScene", scene => {
  scene.env({
    platform: "macos",
    viewport: { width: 200, height: 120, density: 1 },
    backend: "software-reference",
    inset: 0,
    renderMode: "incremental",
  });

  scene.css(`
    #tela { width: 200px; height: 120px; background-color: #f1f0ee; }
    #a { width: 100px; height: 40px; background-color: #ffffff; transition: background-color 1000ms linear; }
    #a:hover { background-color: #111111; }
  `);

  scene.root(() => (
    <div id="tela">
      <div id="a" />
    </div>
  ));

  scene.expectPaint().toContainCommands([{ op: "drawRect", selector: "#a", color: "#ffffff" }]);

  scene.action("hover inicia a transicao", action => {
    action.hover("#a");
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#a", color: "#ffffff" }]);
    action.expectMoving(true);
  });

  scene.action("meio", action => {
    action.advanceTime(500);
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#a", color: "#888888" }]);
  });

  scene.action("reversao parte do valor atual", action => {
    action.pointerLeave();
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#a", color: "#888888" }]);
    action.advanceTime(250);
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#a", color: "#c4c4c4" }]);
  });

  scene.action("fim", action => {
    action.advanceTime(2000);
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#a", color: "#ffffff" }]);
    action.expectMoving(false);
  });
});

// Both siblings resolve to the same resting style during reversal. The
// animated override on the first must never become the second one's base.
describeScene("SharedStyleDuringReversal", scene => {
  scene.env({
    platform: "macos",
    viewport: { width: 200, height: 120, density: 1 },
    backend: "software-reference",
    inset: 0,
    renderMode: "incremental",
  });
  scene.css(`
    .tile { width: 100px; height: 40px; background-color: #ffffff; transition: background-color 1000ms linear; }
    .tile:hover { background-color: #111111; }
  `);
  scene.root(() => (
    <div>
      <div id="first" className="tile" />
      <div id="second" className="tile" />
    </div>
  ));
  scene.action("only the first tile reverses", action => {
    action.hover("#first");
    action.advanceTime(500);
    action.pointerLeave();
    action.advanceTime(250);
    action.expectPaintToContainCommands([
      { op: "drawRect", selector: "#first", color: "#c4c4c4" },
      { op: "drawRect", selector: "#second", color: "#ffffff" },
    ]);
  });
});

console.log("TS_NATIVE_UI_SCENE_MOTION_TRANSITION_DONE");
