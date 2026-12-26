import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// z-index negativo pertence ao contexto do ANCESTRAL (aqui #outer, z-index:0): pinta acima do
// fundo de #outer e ABAIXO do fundo do bloco em fluxo #mid, mesmo #neg sendo filho de #mid.
describeScene("StackingNegativeZBelongsToContextRoot", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 300, density: 1 }, backend: "software-reference" });
  scene.html(`<div id="outer"><div id="mid"><div id="neg"></div></div></div>`);
  scene.css(`
    #outer { position: relative; z-index: 0; width: 200px; height: 200px; background-color: #ffff00; }
    #mid { height: 100px; background-color: #00ff00; }
    #neg { position: absolute; z-index: -1; top: 0; left: 0; width: 50px; height: 150px; background-color: #ff0000; }
  `);
  scene.expectHitTest({ x: 10, y: 10 }).toBe("#mid");
  scene.expectHitTest({ x: 10, y: 120 }).toBe("#neg");
  scene.expectHitTest({ x: 150, y: 150 }).toBe("#outer");
});

console.log("TS_NATIVE_UI_STACKING_NEGATIVE_Z_DONE");
