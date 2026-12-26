import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene, fixture } from "@meedwire/ts-native-ui-test/scene-api";

// Tela de densidade 2: o `srcset` escolhe o arquivo de 2x, e o tamanho natural dele em px de CSS e o do arquivo dividido por 2.
describeScene("ImageHostDensity2x", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 120, density: 2 }, backend: "software-reference" });
  scene.assets({
    "a.png": fixture.image({ width: 40, height: 40, fill: "#111111" }),
    "a@2x.png": fixture.image({ width: 80, height: 80, fill: "#222222" }),
  });
  scene.html(`<div id="wrap"><img id="hero" src="a.png" srcset="a.png 1x, a@2x.png 2x" /></div>`);
  scene.css(`#wrap { width: 200px; height: 120px; } #hero { object-fit: none; }`);
  scene.expectLayout("#hero").toMatchBox({ x: 0, y: 0, width: 40, height: 40 });
  scene.expectPaint().toContainCommands([
    { op: "drawImage", selector: "#hero", src: "a@2x.png", width: 40, height: 40 },
  ]);
  scene.expectPaint().notToContainCommands([{ op: "drawImage", selector: "#hero", src: "a.png" }]);
});
console.log("TS_NATIVE_UI_IMAGE_HOST_DENSITY_DONE");
