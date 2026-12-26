import { console } from "native:console";
import type { UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// CSS Position 3: `position: fixed` nao rola com ninguem e nao e recortado pelo overflow de um ancestral que nao
// o contem. No quadro isto e ESTRUTURAL: o comando do fixed sai DEPOIS do fecho do recorte do contenedor de rolagem,
// fora da faixa que a rolagem retida do bridge translada (a faixa e o que fica entre o recorte e o seu par).
function App(): UINode {
  return (
    <div id="root">
      <div id="sc">
        <div className="row" />
        <div className="row" />
        <div className="row" />
        <div id="fx" />
      </div>
    </div>
  );
}

describeScene("PositionFixedDoesNotScroll", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 200, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0 });
  scene.root(() => <App />);
  scene.css(`
    #root { width: 300px; height: 200px; background-color: #000000; }
    #sc { width: 200px; height: 100px; overflow-y: auto; background-color: #111111; }
    .row { width: 180px; height: 60px; background-color: #333333; }
    #fx { position: fixed; top: 10px; left: 210px; width: 50px; height: 20px; background-color: #ff00ff; }
  `);
  scene.expectLayout("#fx").toMatchBox({ x: 210, y: 10, width: 50, height: 20 });
  // fora do recorte do #sc (x >= 200): o fixed nao e recortado por um ancestral que nao o contem
  scene.expectHitTest({ x: 230, y: 20 }).toBe("#fx");
  scene.action("rolar o contenedor", action => {
    action.scroll("#sc", { deltaY: 40 });
    action.expectLayout("#fx").toMatchBox({ x: 210, y: 10, width: 50, height: 20 });
    action.expectHitTest({ x: 230, y: 20 }).toBe("#fx");
  });
});

console.log("TS_NATIVE_UI_POSITION_FIXED_SCROLL_DONE");
