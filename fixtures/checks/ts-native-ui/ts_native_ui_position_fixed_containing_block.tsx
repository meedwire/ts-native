import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// CSS Position 3 §3: o bloco contenedor de `position: fixed` e a viewport, ou o padding box do ancestral com
// `transform`. `position: relative` NAO o contem, e as porcentagens de um `fixed` resolvem contra ele.
describeScene("PositionFixedContainingBlock", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 300, density: 1 }, backend: "software-reference" });
  scene.html(`
    <div id="tf"><div id="f-transformed"></div></div>
    <div id="rel"><div id="f-relative"></div></div>
    <div id="plain"><div id="f-static"></div></div>
  `);
  scene.css(`
    #tf { transform: translateX(0px); margin: 20px; width: 100px; height: 100px; }
    #rel { position: relative; margin: 20px; width: 100px; height: 100px; }
    #plain { margin: 20px; width: 100px; height: 100px; }
    #f-transformed { position: fixed; top: 5px; left: 7px; width: 50%; height: 10px; }
    #f-relative { position: fixed; top: 5px; left: 7px; width: 50%; height: 50%; }
    #f-static { position: fixed; top: 5px; left: 7px; width: 10px; height: 10px; }
  `);
  // dentro do padding box de #tf (20,20) e 50% = 50 de #tf
  scene.expectLayout("#f-transformed").toMatchBox({ x: 27, y: 25, width: 50, height: 10 });
  // relative nao contem fixed: viewport 300x300
  scene.expectLayout("#f-relative").toMatchBox({ x: 7, y: 5, width: 150, height: 150 });
  scene.expectLayout("#f-static").toMatchBox({ x: 7, y: 5, width: 10, height: 10 });
});

console.log("TS_NATIVE_UI_POSITION_FIXED_CONTAINING_BLOCK_DONE");
