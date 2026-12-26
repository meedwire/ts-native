import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// Cartao com raio por canto e bordas diferentes sem fundo. Pixel do quadro desenhado sem janela, com o mesmo modelo de shader da GPU.
function pixelsScene(platform: "macos" | "android"): void {
  describeScene("PixelsBorderBoxFill-" + platform, scene => {
    scene.env({ platform, viewport: { width: 240, height: 120, density: 1 }, backend: "software-reference", inset: 0 });
    scene.css(`
      #tela { width: 240px; height: 120px; }
      #mix { position: absolute; left: 10px; top: 10px; width: 60px; height: 40px; background-color: #00aa00;
             border-top: 4px solid #000000; border-left: 2px solid #ff00ff; border-radius: 12px 0px 0px 0px; }
    `);
    scene.root(() => (
      <div id="tela">
        <div id="mix" />
      </div>
    ));

    scene.expectElement("#mix").toBePainted();
    // dentro da caixa (fora das bordas e do canto arredondado) vale o fundo do cartao
    scene.expectPixel(40, 30).toBeColor("#00aa00ff", 2);
    scene.expectPixel(60, 45).toBeColor("#00aa00ff", 2);
    scene.expectFailureToContain("cor errada", inner => {
      inner.expectPixelToBeColor(40, 30, "#ff0000ff", 2);
    }, ["pixel (40,30)"]);
  });
}

pixelsScene("macos");
pixelsScene("android");
console.log("PIXELS_BORDER_BOX_FILL_DONE");
