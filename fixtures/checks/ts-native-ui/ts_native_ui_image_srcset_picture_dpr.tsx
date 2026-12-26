import { console } from "native:console";
import { SCENE_IMAGE_FLAG_RESOLVED, describeScene, fixture } from "@meedwire/ts-native-ui-test/scene-api";

// SELECAO DE FONTE: `srcset` por densidade, `srcset` por largura e `<picture>`
// com `media`. Cada cena prova a escolha pelo COMANDO emitido — a `src` que sai
// no drawImage e a `currentSrc` de verdade, nao o atributo cru.
describeScene("ImageSrcsetDensity2x", scene => {
  scene.env({ platform: "android", viewport: { width: 200, height: 120, density: 2 }, backend: "software-reference" });
  scene.assets({
    "a-1x.png": fixture.image({ width: 32, height: 32, fill: "#111111" }),
    "a-2x.png": fixture.image({ width: 64, height: 64, fill: "#222222" }),
    "a-3x.png": fixture.image({ width: 96, height: 96, fill: "#333333" }),
  });
  scene.html(`<div id="wrap"><img id="hero" src="a-1x.png" srcset="a-1x.png 1x, a-2x.png 2x, a-3x.png 3x" /></div>`);
  scene.css(`
    #wrap { width: 200px; height: 120px; }
    #hero { width: 50px; height: 50px; }
  `);
  // Densidade 2 escolhe o 2x EXATO, nunca o 3x: pegar "o maior por seguranca"
  // gastaria o dobro de memoria de textura sem ganho nenhum de nitidez.
  scene.expectPaint().toContainCommands([
    { op: "drawImage", selector: "#hero", src: "a-2x.png", flags: SCENE_IMAGE_FLAG_RESOLVED },
  ]);
  scene.expectPaint().notToContainCommands([
    { op: "drawImage", selector: "#hero", src: "a-1x.png" },
    { op: "drawImage", selector: "#hero", src: "a-3x.png" },
  ]);
});

describeScene("ImageSrcsetDensity1x", scene => {
  scene.env({ platform: "android", viewport: { width: 200, height: 120, density: 1 }, backend: "software-reference" });
  scene.assets({
    "a-1x.png": fixture.image({ width: 32, height: 32, fill: "#111111" }),
    "a-2x.png": fixture.image({ width: 64, height: 64, fill: "#222222" }),
  });
  scene.html(`<div id="wrap"><img id="hero" src="a-1x.png" srcset="a-1x.png 1x, a-2x.png 2x" /></div>`);
  scene.css(`
    #wrap { width: 200px; height: 120px; }
    #hero { width: 50px; height: 50px; }
  `);
  scene.expectPaint().toContainCommands([
    { op: "drawImage", selector: "#hero", src: "a-1x.png", flags: SCENE_IMAGE_FLAG_RESOLVED },
  ]);
});

describeScene("ImagePictureMediaMatch", scene => {
  scene.env({ platform: "android", viewport: { width: 200, height: 140, density: 1 }, backend: "software-reference" });
  scene.assets({
    "wide.png": fixture.image({ width: 120, height: 60, fill: "#0a7d3f" }),
    "narrow.png": fixture.image({ width: 60, height: 60, fill: "#7d0a3f" }),
  });
  scene.html(`
    <div id="wrap">
      <picture id="pic">
        <source media="(min-width: 600px)" srcset="wide.png" />
        <source media="(max-width: 400px)" srcset="narrow.png" />
        <img id="shot" src="wide.png" />
      </picture>
    </div>
  `);
  scene.css(`
    #wrap { width: 200px; height: 140px; }
    #shot { width: 60px; height: 60px; }
  `);
  // Viewport 200: a primeira `<source>` NAO casa (min-width 600), a segunda casa.
  scene.expectPaint().toContainCommands([
    { op: "drawImage", selector: "#shot", src: "narrow.png", flags: SCENE_IMAGE_FLAG_RESOLVED },
  ]);
  scene.expectPaint().notToContainCommands([{ op: "drawImage", selector: "#shot", src: "wide.png" }]);
});

describeScene("ImagePictureWithoutImgDoesNotLeak", scene => {
  scene.env({ platform: "android", viewport: { width: 200, height: 200, density: 1 }, backend: "software-reference" });
  scene.assets({
    "do-picture.png": fixture.image({ width: 30, height: 30, fill: "#aa0000" }),
    "propria.png": fixture.image({ width: 30, height: 30, fill: "#00aa00" }),
  });
  // `<picture>` SEM `<img>` dentro: a escolha da `<source>` nao pertence a
  // ninguem. O `<img>` de baixo, que nao esta nesse picture, tem que usar a
  // PROPRIA origem — antes ele herdava a escolha pendente.
  scene.html(`
    <div id="wrap">
      <picture id="orfao">
        <source media="(max-width: 400px)" srcset="do-picture.png" />
      </picture>
      <div id="meio"></div>
      <img id="solto" src="propria.png" />
    </div>
  `);
  scene.css(`
    #wrap { width: 200px; height: 200px; }
    #meio { width: 10px; height: 10px; }
    #solto { width: 30px; height: 30px; }
  `);

  scene.expectPaint().toContainCommands([
    { op: "drawImage", selector: "#solto", src: "propria.png", flags: SCENE_IMAGE_FLAG_RESOLVED },
  ]);
  scene.expectPaint().notToContainCommands([
    { op: "drawImage", selector: "#solto", src: "do-picture.png" },
  ]);
});

console.log("TS_NATIVE_UI_IMAGE_SRCSET_PICTURE_DPR_DONE");
