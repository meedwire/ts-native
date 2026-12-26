// Quebra de linha do CSS Text 3: `pre-line` com a quebra do texto, `nowrap`, `text-transform`, `text-indent` so na primeira linha e o alinhamento.
import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

describeScene("TextBreaking", scene => {
  scene.env({ viewport: { width: 300, height: 300, density: 1 } });
  scene.css(`
    #root { width: 300px; height: 300px; padding: 10px; box-sizing: border-box; font-size: 10px; line-height: 14px; }
    #preline { width: 120px; height: 28px; white-space: pre-line; }
    #nowrap { width: 30px; height: 14px; white-space: nowrap; text-transform: uppercase; letter-spacing: 2px; word-spacing: 4px; }
    #wraps { width: 30px; height: 28px; }
    #indent { width: 120px; height: 28px; white-space: pre-line; text-indent: 12px; }
  `);
  scene.root(() => (
    <div id="root">
      <div id="preline">{"alpha beta\ngamma"}</div>
      <div id="nowrap">alpha beta</div>
      <div id="wraps">alpha beta</div>
      <div id="indent">{"first\nsecond"}</div>
    </div>
  ));
  scene.expectText("#preline").toHaveLines([{ text: "alpha beta", x: 10, y: 10, height: 14 }, { text: "gamma", x: 10, y: 24, height: 14 }]);
  scene.expectText("#nowrap").toHaveLines([{ text: "ALPHA BETA", x: 10, y: 38, height: 14 }]);
  scene.expectText("#wraps").toHaveLines([{ text: "alpha", x: 10, y: 52 }, { text: "beta", x: 10, y: 66 }]);
  scene.expectText("#indent").toHaveLines([{ text: "first", x: 22, y: 80 }, { text: "second", x: 10, y: 94 }]);
});

console.log("TS_NATIVE_UI_SCENE_TEXT_BREAKING_DONE");
