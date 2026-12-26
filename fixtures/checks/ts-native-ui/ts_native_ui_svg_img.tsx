import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene, ntuiSvgAssetRegister } from "@meedwire/ts-native-ui-test/scene-api";

// `<img src="x.svg">`: o provider de compilacao registra o markup por ntuiSvgAssetRegister(literal, markup); aqui o fixture faz o mesmo
// a mao (o harness Bun nao passa pelo provider). A caixa e substituida como a de qualquer `<img>`; pixel 1x/2x, layout e hit-test.

ntuiSvgAssetRegister(
  "assets/sq.svg",
  '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20"><rect x="5" y="5" width="10" height="10" fill="#ff0000"/></svg>',
);
ntuiSvgAssetRegister(
  "assets/mono.svg",
  '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8" fill="currentColor"/></svg>',
);

function pixelsScene(density: number): void {
  describeScene("SvgImg-" + density + "x", scene => {
    scene.env({ platform: "macos", viewport: { width: 120, height: 60, density }, backend: "software-reference", inset: 0 });
    scene.css(`
      #tela { width: 120px; height: 60px; background-color: #ffffff; }
      #sq { position: absolute; left: 10px; top: 10px; width: 20px; height: 20px; }
      #m1 { position: absolute; left: 60px; top: 10px; width: 20px; height: 20px; color: #0000ff; }
      #m2 { position: absolute; left: 90px; top: 10px; width: 20px; height: 20px; color: #00aa00; }
    `);
    scene.root(() => (
      <div id="tela">
        <img id="sq" src="assets/sq.svg" alt="sq" />
        <img id="m1" src="assets/mono.svg" alt="m1" />
        <img id="m2" src="assets/mono.svg" alt="m2" />
      </div>
    ));
    scene.expectLayout("#sq").toMatchBox({ x: 10, y: 10, width: 20, height: 20 });
    scene.expectPixel(20, 20).toBeColor("#ff0000ff", 3);
    scene.expectPixel(11, 11).toBeColor("#ffffffff", 3);
    scene.expectPixel(70, 20).toBeColor("#0000ffff", 3);
    scene.expectPixel(100, 20).toBeColor("#00aa00ff", 3);
    scene.expectHitTestToBe({ x: 20, y: 20 }, "#sq");
  });
}

pixelsScene(1);
pixelsScene(2);

console.log("TS_NATIVE_UI_SVG_IMG_DONE");
