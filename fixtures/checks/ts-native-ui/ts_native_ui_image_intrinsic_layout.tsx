import { console } from "native:console";
import { describeScene, fixture } from "@meedwire/ts-native-ui-test/scene-api";

// DIMENSAO INTRINSECA e PARSER. Um `<img>` sem CSS tem que medir o tamanho da
// TEXTURA, e `<img ...>` (sem barra) tem que produzir o mesmo no que
// `<img ... />` — os dois sao a mesma coisa em HTML.
describeScene("ImageIntrinsicSize", scene => {
  scene.env({ platform: "android", viewport: { width: 200, height: 200, density: 1 }, backend: "software-reference" });
  scene.assets({ "logo.png": fixture.image({ width: 40, height: 30, fill: "#884400" }) });
  scene.html(`<div id="host"><img id="logo" src="logo.png" /></div>`);
  scene.css(`#host { width: 200px; }`);

  // Sem width/height no CSS: a caixa e a da textura, nao a do container.
  scene.expectLayout("#logo").toMatchBox({ x: 0, y: 0, width: 40, height: 30 });
  scene.expectPaint().toContainCommands([
    { op: "drawImage", selector: "#logo", src: "logo.png", width: 40, height: 30 },
  ]);
});

describeScene("ImageVoidTagWithoutSlash", scene => {
  scene.env({ platform: "android", viewport: { width: 200, height: 200, density: 1 }, backend: "software-reference" });
  scene.assets({ "logo.png": fixture.image({ width: 40, height: 30, fill: "#884400" }) });
  // SEM a barra de fechamento, e com um irmao DEPOIS: se o parser tratasse
  // `<img>` como container, o `<span>` viraria filho da imagem e sumiria do
  // fluxo — o erro classico de elemento void mal fechado.
  scene.html(`<div id="host"><img id="logo" src="logo.png"><span id="tail">fim</span></div>`);
  scene.css(`
    #host { width: 200px; }
    #tail { width: 60px; height: 20px; font-size: 12px; }
  `);

  scene.expectLayout("#logo").toMatchBox({ x: 0, y: 0, width: 40, height: 30 });
  scene.expectPaint().toContainCommands([
    { op: "drawImage", selector: "#logo", src: "logo.png", width: 40, height: 30 },
    { op: "drawText", selector: "#tail", text: "fim" },
  ]);
});

describeScene("ImageAttributeSizeHint", scene => {
  scene.env({ platform: "android", viewport: { width: 200, height: 200, density: 1 }, backend: "software-reference" });
  // SEM asset declarado: a textura nunca resolve. Os atributos `width`/`height`
  // sao a unica dimensao disponivel, e e para isso que eles existem no HTML —
  // reservar a caixa antes da imagem chegar, sem pulo de layout.
  scene.html(`<div id="host"><img id="ph" src="pendente.png" width="50" height="25" /></div>`);
  scene.css(`#host { width: 200px; }`);

  scene.expectLayout("#ph").toMatchBox({ x: 0, y: 0, width: 50, height: 25 });
});

describeScene("ImageInFlexRow", scene => {
  scene.env({ platform: "android", viewport: { width: 240, height: 200, density: 1 }, backend: "software-reference" });
  scene.assets({
    "a.png": fixture.image({ width: 30, height: 30, fill: "#101010" }),
    "b.png": fixture.image({ width: 30, height: 30, fill: "#202020" }),
  });
  scene.html(`
    <div id="row">
      <img id="a" src="a.png" />
      <img id="b" src="b.png" />
    </div>
  `);
  scene.css(`
    #row { display: flex; flex-direction: row; width: 200px; height: 40px; gap: 10px; }
    #a, #b { width: 30px; height: 30px; }
  `);

  scene.expectPaint().toContainCommands([
    { op: "drawImage", selector: "#a", src: "a.png", x: 0, width: 30 },
    { op: "drawImage", selector: "#b", src: "b.png", x: 40, width: 30 },
  ]);
});

console.log("TS_NATIVE_UI_IMAGE_INTRINSIC_LAYOUT_DONE");
