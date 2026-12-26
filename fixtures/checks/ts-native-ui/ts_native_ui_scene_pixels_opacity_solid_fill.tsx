import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// `opacity: .5` sobre caixa de fundo solido: o fundo tem que sair misturado com o que esta atras (preto 50% sobre #f5f6f8 = #7a7b7c),
// nao opaco (ui-reference `efeitos | pixel #fx-opacity`).
function pixelsScene(platform: "macos" | "android"): void {
  describeScene("PixelsOpacitySolid-" + platform, scene => {
    scene.env({ platform, viewport: { width: 240, height: 120, density: 1 }, backend: "software-reference", inset: 0 });
    scene.css(`
      #tela { width: 240px; height: 120px; background-color: #f5f6f8; }
      #o { position: absolute; left: 10px; top: 10px; width: 120px; height: 60px; background-color: #000000; opacity: 0.5; }
    `);
    scene.root(() => (
      <div id="tela">
        <div id="o" />
      </div>
    ));

    scene.expectPixel(70, 40).toBeColor("#7a7b7cff", 3);
  });
}

pixelsScene("macos");
pixelsScene("android");
console.log("PIXELS_OPACITY_SOLID_FILL_DONE");
