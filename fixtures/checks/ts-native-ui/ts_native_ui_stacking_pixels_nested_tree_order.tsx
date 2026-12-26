import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// CSS 2.1 Appendix E: siblings at stack level zero paint in tree order.
function paintScene(platform: "macos" | "android", display: string): void {
  const env = { platform, viewport: { width: 240, height: 240, density: 1 }, backend: "software-reference" as const, inset: 0 };
  describeScene("PixelsAbsoluteSiblingBeforeRelative-" + platform + display, scene => {
    scene.env(env);
    scene.css(`
      #a { display: ${display}; position: relative; width: 120px; height: 120px; background-color: #ffff00; }
      #abs { position: absolute; top: 0; left: 0; width: 80px; height: 80px; background-color: #00aa00; }
      #b { position: relative; width: 60px; height: 60px; background-color: #ff0000; }
    `);
    scene.root(() => (
      <div id="tela">
        <div id="a">
          <div id="abs" />
          <div id="b" />
        </div>
      </div>
    ));
    // sobreposicao b (0..60) x abs (0..80): na ordem da arvore o `relative` b vem depois do `absolute` abs e pinta acima.
    scene.expectPixel(30, 30).toBeColor("#ff0000ff", 2);
    // so o abs (60..80)
    scene.expectPixel(70, 70).toBeColor("#00aa00ff", 2);
    // so o fundo do a (80..120)
    scene.expectPixel(100, 100).toBeColor("#ffff00ff", 2);
  });
}

paintScene("macos", "block");
paintScene("android", "block");
paintScene("macos", "flex");
paintScene("android", "flex");
console.log("TS_NATIVE_UI_STACKING_PIXELS_NESTED_TREE_ORDER_DONE");
