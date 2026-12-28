import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene, fixture } from "@meedwire/ts-native-ui-test/scene-api";

// Uma imagem de endereço `https:` ocupa a caixa dada no CSS e é desenhada quando chega; a que não chega mostra o `alt`.
describeScene("ImageFromNetwork", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 200, density: 1 }, backend: "software-reference" });
  scene.assets({
    "https://photos.test/a.png": fixture.image({ width: 400, height: 400, fill: "#ff0000" }),
    "https://photos.test/lost.png": fixture.brokenImage({ reason: "the server answered 404" }),
  });
  scene.html(`<div id="wrap"><img id="photo" src="https://photos.test/a.png" /><img id="lost" src="https://photos.test/lost.png" alt="sem foto" /></div>`);
  scene.css(`#wrap { width: 200px; height: 200px; } #photo, #lost { display: block; width: 60px; height: 50px; }`);
  scene.expectLayout("#photo").toMatchBox({ x: 0, y: 0, width: 60, height: 50 });
  scene.expectLayout("#lost").toMatchBox({ x: 0, y: 50, width: 60, height: 50 });
  scene.expectPaint().toContainCommands([{ op: "drawImage", selector: "#photo", src: "https://photos.test/a.png" }]);
  scene.expectPaint().notToContainCommands([{ op: "drawImage", selector: "#lost", src: "https://photos.test/lost.png" }]);
});
console.log("TS_NATIVE_UI_IMAGE_FROM_NETWORK_DONE");
