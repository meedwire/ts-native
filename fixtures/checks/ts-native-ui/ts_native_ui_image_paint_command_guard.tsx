import { console } from "native:console";
import { describeScene, fixture } from "@meedwire/ts-native-ui-test/scene-api";

// CANARIO DO FALSO POSITIVO.
//
// A assercao de `drawImage` ja passou lendo uma side-table alimentada pelo
// PARSER do markup: bastava existir `<img src=...>` no HTML para ela dar verde,
// mesmo com o renderizador emitindo ZERO comando de imagem. Esta cena trava as
// tres formas de enganar a assercao. Se qualquer uma voltar a passar, este
// arquivo falha.
describeScene("ImagePaintCommandGuard", scene => {
  scene.env({ platform: "android", viewport: { width: 200, height: 120, density: 1 }, backend: "software-reference" });
  scene.assets({ "real.png": fixture.image({ width: 40, height: 40, fill: "#2f6fed" }) });
  scene.html(`
    <div id="row">
      <img id="real" src="real.png" />
      <div id="decoy"></div>
    </div>
  `);
  scene.css(`
    #row { display: flex; flex-direction: row; width: 200px; height: 80px; }
    #real { width: 40px; height: 40px; }
    #decoy { width: 40px; height: 40px; background-color: #cccccc; }
  `);

  // 1. O comando REAL existe e casa por seletor, origem e geometria.
  scene.expectPaint().toContainCommands([
    { op: "drawImage", selector: "#real", src: "real.png", x: 0, y: 0, width: 40, height: 40 },
  ]);

  scene.expectPaint().notToContainCommands([
    // 2. Origem ERRADA nao pode casar. A side-table casava por seletor e devolvia
    //    a origem do markup, entao um `src` mentiroso so falhava por acaso.
    { op: "drawImage", selector: "#real", src: "outra.png" },
    // 3. Um elemento QUE NAO E IMAGEM nao pode produzir drawImage. Com o retorno
    //    incondicional (`if (op === "drawImage") return true`) este caso passava.
    { op: "drawImage", selector: "#decoy" },
    // 4. Geometria errada nao pode casar: prova que o comando comparado e o de
    //    verdade, com retangulo proprio, e nao um "existe imagem nessa cena".
    { op: "drawImage", selector: "#real", width: 999 },
  ]);
});

console.log("TS_NATIVE_UI_IMAGE_PAINT_COMMAND_GUARD_DONE");
