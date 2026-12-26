import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// Gradiente linear pinta a caixa inteira. Pixel do quadro desenhado sem janela, com o mesmo modelo de shader da GPU.
function pixelsScene(platform: "macos" | "android"): void {
  describeScene("PixelsGradient-" + platform, scene => {
    scene.env({ platform, viewport: { width: 240, height: 120, density: 1 }, backend: "software-reference", inset: 0 });
    scene.css(`
      #tela { width: 240px; height: 120px; }
      #grad { position: absolute; left: 10px; top: 10px; width: 200px; height: 40px; background-image: linear-gradient(90deg, #ff0000, #0000ff); }
      #vazio { position: absolute; left: 10px; top: 80px; width: 40px; height: 20px; }
    `);
    scene.root(() => (
      <div id="tela">
        <div id="grad" />
        <div id="vazio" />
      </div>
    ));

    scene.expectRegion("#grad").toHaveGradient("#ff0000ff", "#0000ffff", "x", 12);
    scene.expectElement("#grad").toBePainted();
    // canario: asserção que nunca falha nao prova nada
    scene.expectFailureToContain("gradiente chapado", inner => {
      inner.expectRegion("#vazio").toHaveGradient("#ff0000ff", "#0000ffff", "x", 12);
    }, ["gradiente"]);
    scene.expectFailureToContain("nada pintado", inner => {
      inner.expectElement("#vazio").toBePainted();
    }, ["nada foi pintado"]);
  });
}

pixelsScene("macos");
pixelsScene("android");
console.log("PIXELS_GRADIENT_DONE");
