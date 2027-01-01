import { console } from "native:console";
import { signal } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// `leaveClassName`: o app tira o elemento da arvore e o motor o mantem, sem toque, ate a animacao da classe acabar.
const open = signal(true);
const below = signal(0);
const side = signal("left");

function Menu(): JSX.Element {
  return (
    <div id="anchor">
      {open.get() ? <div id="menu" leaveClassName="out" onClick={() => open.set(false)} /> : null}
      <div className={"flag " + side.get()} leaveClassName="out" />
    </div>
  );
}

describeScene("LeaveAnimationScene", scene => {
  scene.env({
    platform: "macos",
    viewport: { width: 200, height: 120, density: 1 },
    backend: "software-reference",
    inset: 0,
    renderMode: "incremental",
  });

  scene.css(`
    #page { width: 200px; height: 120px; background-color: #f1f0ee; }
    #anchor { position: relative; height: 40px; }
    #menu { position: absolute; top: 0; left: 0; width: 100px; height: 40px; background-color: #ffffff; }
    .flag { position: absolute; top: 60px; width: 20px; height: 20px; background-color: #ff0000; }
    .left { left: 0; }
    .right { left: 100px; }
    .out { animation: out 1000ms linear both; }
    @keyframes out { from { background-color: #ffffff; } to { background-color: #111111; } }
  `);

  scene.root(() => (
    <div id="page" onClick={() => below.set(below.get() + 1)}>
      <Menu />
    </div>
  ));

  scene.action("parado", action => {
    action.expectPaintToContainCommands([{ op: "drawRect", color: "#ffffff" }]);
    action.expectMoving(false);
  });

  scene.action("trocar de classe nao e sair: nada fica no lugar de antes", action => {
    side.set("right");
    action.advanceTime(16);
    action.expectPixelToBeColor(110, 70, "#ff0000");
    action.expectPixelToBeColor(10, 70, "#f1f0ee");
    action.expectMoving(false);
  });

  scene.action("sai da arvore e continua na tela", action => {
    action.click("#menu");
    action.expectMoving(true);
    action.advanceTime(500);
    action.expectPaintToContainCommands([{ op: "drawRect", color: "#888888" }]);
  });

  scene.action("some no fim, sem quadro a mais", action => {
    action.advanceTime(600);
    action.expectPixelToBeColor(50, 20, "#f1f0ee");
    action.expectMoving(false);
  });
});

console.log("TS_NATIVE_UI_SCENE_LEAVE_ANIMATION_DONE");
