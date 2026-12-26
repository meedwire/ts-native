import { console } from "native:console";
import { signal } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// O que se move enquanto a tela em volta muda: uma classe no topo, vizinhos que entram e saem, largura em parte da caixa
// de fora e valores escritos no próprio elemento.
const open = signal(false), step = signal(0);

function Side() {
  step.get();
  return <div id="side" className="side" onClick={() => {}} />;
}
function Track() {
  const at = step.get();
  return (
    <div id="track" className="track">
      {at > 0 ? <div className="extra" /> : null}
      <div id="fill" className={at > 0 ? "fill full" : "fill"} />
      <div id="knob" className="knob" style={{ transform: `translateX(${at * 80}px)`, transition: "transform 200ms cubic-bezier(0, 0, 1, 1)" }} />
    </div>
  );
}

describeScene("MotionAroundScene", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 120, density: 1 }, backend: "software-reference", inset: 0, renderMode: "incremental" });
  scene.css(`
    #tela { width: 200px; height: 120px; background-color: #ffffff; }
    .side { width: 40px; height: 20px; background-color: #000000; transition: width 200ms linear; }
    .open .side { width: 120px; }
    .track { width: 160px; height: 40px; }
    .extra { height: 4px; }
    .fill { width: 25%; height: 10px; background-color: #ff0000; transition: width 200ms linear; }
    .full { width: 100%; }
    .knob { width: 10px; height: 10px; background-color: #0000ff; }
  `);
  scene.root(() => (
    <div id="tela" className={open.get() ? "open" : ""}>
      <Side />
      <Track />
    </div>
  ));

  scene.action("a classe do topo move o que esta num componente", action => {
    open.set(true);
    action.advanceTime(0);
    action.advanceTime(100);
    action.expectPixelToBeColor(70, 10, "#000000");
    action.expectPixelToBeColor(90, 10, "#ffffff");
    action.advanceTime(200);
    action.expectPixelToBeColor(110, 10, "#000000");
    action.expectMoving(false);
  });

  scene.action("um vizinho entra: largura em % e transform do elemento seguem ate o fim", action => {
    step.set(1);
    action.advanceTime(0);
    action.advanceTime(100);
    action.expectPixelToBeColor(90, 30, "#ff0000");
    action.expectPixelToBeColor(110, 30, "#ffffff");
    action.expectPixelToBeColor(45, 38, "#0000ff");
    action.advanceTime(50);
    action.expectPixelToBeColor(125, 30, "#ff0000");
    action.advanceTime(200);
    action.expectPixelToBeColor(155, 30, "#ff0000");
    action.expectPixelToBeColor(85, 38, "#0000ff");
    action.expectMoving(false);
  });
});

console.log("TS_NATIVE_UI_SCENE_MOTION_AROUND_DONE");
