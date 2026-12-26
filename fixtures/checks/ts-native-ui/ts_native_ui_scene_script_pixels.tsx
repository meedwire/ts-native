import { console } from "native:console";
import { signal } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// `scene.script`: o roteiro de linhas (tap/taptext/size/groups) com asserção de pixel depois de cada
// passo. O toque passa pelo hit-test e pelo handler reais; o transform so existe depois do toque.
const moved = signal<boolean>(false);

function toggleMoved(): void {
  moved.set(!moved.get());
}

describeScene("ScenePixelsScript", scene => {
  scene.env({ platform: "macos", viewport: { width: 240, height: 120, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #tela { width: 240px; height: 120px; }
    #botao { position: absolute; left: 10px; top: 10px; width: 80px; height: 30px; background-color: #2563eb; color: #ffffff; font-size: 14px; line-height: 20px; }
    #caixa { position: absolute; left: 100px; top: 50px; width: 40px; height: 20px; background-color: #ff0000; }
    #caixa.mov { transform: scale(2); }
  `);
  scene.root(() => (
    <div id="tela">
      <div id="botao" onClick={toggleMoved}>Mover</div>
      <div id="caixa" className={moved.get() ? "mov" : ""} />
    </div>
  ));

  scene.script("mover", `
    # antes do toque: sem transform, a caixa ocupa 40x20
    size 240 120
    frame
    expect text Mover
    expect transforms 0
    expect pixel 120 60 #ff0000ff
    expect pixel 90 45 #101317ff
    taptext Mover
    expect transforms 1
    groups
    # depois: scale(2) em torno do centro (120,60) cobre (80,40)..(160,80)
    expect pixel 90 45 #ff0000ff
    expect pixel 150 75 #ff0000ff
    expect color #botao #2563ebff 40
    expect painted #caixa
  `);

  // canarios: o roteiro FALHA quando a cena nao e a esperada
  scene.expectFailureToContain("pixel antes do toque", inner => {
    inner.script("errado", `
      expect pixel 90 45 #00ff00ff
    `);
  }, ["pixel (90,45)"]);
  scene.expectFailureToContain("verbo desconhecido", inner => {
    inner.script("errado", `
      pular 3
    `);
  }, ["verbo desconhecido"]);
  scene.expectFailureToContain("transform ausente", inner => {
    inner.script("errado", `
      expect transforms 5
    `);
  }, ["grupos de transform"]);
});

console.log("SCENE_SCRIPT_PIXELS_DONE");
