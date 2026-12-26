import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// Borda com cor DIFERENTE por lado e `border-radius`: o anel de um spinner (`border: 2px solid rgba(...,.2); border-top-color: opaco`).
// No Chrome cada lado pinta com a sua cor ate a diagonal dos cantos; o lado de cima e o unico opaco. Pixel do quadro da ponte, sem janela.
describeScene("BorderSideColorRadius", scene => {
  scene.env({ platform: "macos", viewport: { width: 60, height: 60, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #tela { width: 60px; height: 60px; background-color: #000000; }
    #anel { position: absolute; left: 10px; top: 10px; width: 40px; height: 40px; border: 4px solid rgba(255, 255, 255, 0.2); border-top-color: #ffffff; border-radius: 20px; box-sizing: border-box; }
  `);
  scene.root(() => (
    <div id="tela">
      <div id="anel" />
    </div>
  ));
  scene.action("o lado de cima e opaco; os outros a 20%", action => {
    action.expectPixelToBeColor(30, 11, "#ffffffff", 6);
    action.expectPixelToBeColor(48, 30, "#333333ff", 6);
    action.expectPixelToBeColor(30, 48, "#333333ff", 6);
    action.expectPixelToBeColor(11, 30, "#333333ff", 6);
  });
});
console.log("BORDER_SIDE_COLOR_RADIUS_DONE");
