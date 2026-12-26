import { console } from "native:console";
import { describeScene, fixture } from "@meedwire/ts-native-ui-test/scene-api";

// CAIXA SUBSTITUIDA: os cinco `object-fit`, `object-position` e
// `image-rendering`. Todos usam a MESMA caixa (100x50) e a MESMA textura
// (100x100), entao a unica coisa que muda entre os casos e o destino e o
// RECORTE — e e exatamente isso que a cena afirma.
describeScene("ImageObjectFit", scene => {
  scene.env({ platform: "android", viewport: { width: 140, height: 400, density: 1 }, backend: "software-reference" });
  scene.assets({ "sq.png": fixture.image({ width: 100, height: 100, fill: "#3355ff" }) });
  scene.html(`
    <div id="stack">
      <img id="fill" src="sq.png" />
      <img id="contain" src="sq.png" />
      <img id="cover" src="sq.png" />
      <img id="none" src="sq.png" />
      <img id="down" src="sq.png" />
    </div>
  `);
  scene.css(`
    #stack { width: 100px; }
    #fill, #contain, #cover, #none, #down { width: 100px; height: 50px; }
    #fill { object-fit: fill; }
    #contain { object-fit: contain; }
    #cover { object-fit: cover; }
    #none { object-fit: none; }
    #down { object-fit: scale-down; }
  `);

  scene.expectPaint().toContainCommands([
    // `fill` deforma: ocupa a caixa toda e amostra a textura toda.
    { op: "drawImage", selector: "#fill", width: 100, height: 50, uvX: 0, uvY: 0, uvWidth: 1, uvHeight: 1 },
    // `contain` cabe inteira: 100x100 a escala 0.5 = 50x50, centrada em x.
    { op: "drawImage", selector: "#contain", width: 50, height: 50, uvX: 0, uvY: 0, uvWidth: 1, uvHeight: 1 },
    // `cover` cobre e RECORTA: destino igual ao do `fill`, mas metade vertical da
    // textura. Sem assercao de uv, este caso seria indistinguivel de `fill`.
    { op: "drawImage", selector: "#cover", width: 100, height: 50, uvX: 0, uvY: 0.25, uvWidth: 1, uvHeight: 0.5 },
    // `none` mantem o tamanho natural: 100x100 numa caixa 100x50 recorta igual.
    { op: "drawImage", selector: "#none", width: 100, height: 50, uvX: 0, uvY: 0.25, uvWidth: 1, uvHeight: 0.5 },
    // `scale-down` = o menor entre `none` e `contain`; aqui ganha `contain`.
    { op: "drawImage", selector: "#down", width: 50, height: 50, uvWidth: 1, uvHeight: 1 },
  ]);
});

describeScene("ImageObjectPosition", scene => {
  scene.env({ platform: "android", viewport: { width: 140, height: 300, density: 1 }, backend: "software-reference" });
  scene.assets({ "sq.png": fixture.image({ width: 100, height: 100, fill: "#3355ff" }) });
  scene.html(`
    <div id="stack">
      <img id="left" src="sq.png" />
      <img id="right" src="sq.png" />
      <img id="topcut" src="sq.png" />
    </div>
  `);
  scene.css(`
    #stack { width: 100px; }
    #left, #right, #topcut { width: 100px; height: 50px; }
    #left { object-fit: contain; object-position: left center; }
    #right { object-fit: contain; object-position: right center; }
    #topcut { object-fit: cover; object-position: center top; }
  `);

  scene.expectPaint().toContainCommands([
    // 50 de largura numa caixa de 100: encostado a esquerda vs a direita.
    { op: "drawImage", selector: "#left", x: 0, width: 50, height: 50 },
    { op: "drawImage", selector: "#right", x: 50, width: 50, height: 50 },
    // `center top` recorta a METADE DE BAIXO: o uv comeca em 0.
    { op: "drawImage", selector: "#topcut", uvY: 0, uvHeight: 0.5 },
  ]);
});

describeScene("ImageRenderingSampler", scene => {
  scene.env({ platform: "android", viewport: { width: 140, height: 200, density: 1 }, backend: "software-reference" });
  scene.assets({ "sq.png": fixture.image({ width: 8, height: 8, fill: "#3355ff" }) });
  scene.html(`
    <div id="stack">
      <img id="smooth" src="sq.png" />
      <img id="pixel" src="sq.png" />
    </div>
  `);
  scene.css(`
    #stack { width: 64px; }
    #smooth, #pixel { width: 64px; height: 64px; }
    #pixel { image-rendering: pixelated; }
  `);

  // `image-rendering` NAO muda geometria nenhuma: ele muda o AMOSTRADOR. Por
  // isso a assercao e sobre `sampler`, e nao sobre a caixa.
  scene.expectPaint().toContainCommands([
    { op: "drawImage", selector: "#smooth", sampler: 1 },
    { op: "drawImage", selector: "#pixel", sampler: 0 },
  ]);
});

console.log("TS_NATIVE_UI_IMAGE_OBJECT_FIT_POSITION_DONE");
