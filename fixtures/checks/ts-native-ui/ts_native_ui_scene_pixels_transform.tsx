import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// `transform` move o que e pintado, nao o layout. Pixel do quadro desenhado sem janela, com o mesmo modelo de shader da GPU.
function pixelsScene(platform: "macos" | "android"): void {
  describeScene("PixelsTransform-" + platform, scene => {
    scene.env({ platform, viewport: { width: 240, height: 120, density: 1 }, backend: "software-reference", inset: 0 });
    scene.css(`
      #tela { width: 240px; height: 120px; }
      #mov { position: absolute; left: 100px; top: 50px; width: 40px; height: 20px; background-color: #ff0000; transform: scale(2); }
    `);
    scene.root(() => (
      <div id="tela">
        <div id="mov" />
      </div>
    ));

    // scale(2) em torno do centro (120,60): a caixa 40x20 vira 80x40 em (80,40)..(160,80)
    scene.expectRegion({ x: 80, y: 40, width: 80, height: 40 }).toBeTransformedBox(
      [{ x: 80, y: 40 }, { x: 160, y: 40 }, { x: 160, y: 80 }, { x: 80, y: 80 }],
      "#ff0000ff",
      2,
    );
    scene.expectFailureToContain("quadrilatero sem transform", inner => {
      inner.expectRegion("#mov").toBeTransformedBox(
        [{ x: 100, y: 50 }, { x: 140, y: 50 }, { x: 140, y: 70 }, { x: 100, y: 70 }],
        "#ff0000ff",
        2,
      );
    }, ["quadrilatero"]);
  });
}

pixelsScene("macos");
pixelsScene("android");
console.log("PIXELS_TRANSFORM_DONE");
