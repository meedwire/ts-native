import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// `<svg>` no render: UMA caixa substituida (como `<img>`), pintada com o raster do proprio motor pelo caminho de textura das imagens.
// Pixel do quadro sem janela, 1x e 2x; layout pela caixa do `<svg>`.

function pixelsScene(platform: "macos" | "android", density: number): void {
  describeScene("SvgPixels-" + platform + "-" + density + "x", scene => {
    scene.env({ platform, viewport: { width: 120, height: 60, density }, backend: "software-reference", inset: 0 });
    scene.css(`
      #tela { width: 120px; height: 60px; background-color: #ffffff; }
      #sq { position: absolute; left: 10px; top: 10px; width: 20px; height: 20px; }
      #a { position: absolute; left: 60px; top: 10px; width: 20px; height: 20px; color: #0000ff; }
      #b { position: absolute; left: 90px; top: 10px; width: 20px; height: 20px; color: #00aa00; }
    `);
    scene.root(() => (
      <div id="tela">
        <svg id="sq" viewBox="0 0 20 20">
          <rect x="5" y="5" width="10" height="10" fill="#ff0000" />
        </svg>
        <svg id="a" viewBox="0 0 20 20">
          <circle cx="10" cy="10" r="8" fill="currentColor" />
        </svg>
        <svg id="b" viewBox="0 0 20 20">
          <circle cx="10" cy="10" r="8" fill="currentColor" />
        </svg>
      </div>
    ));

    // forma e cor fixa: o quadrado vermelho de 10x10 no meio de uma caixa de 20x20; fora dele o fundo branco
    scene.expectPixel(20, 20).toBeColor("#ff0000ff", 3);
    scene.expectPixel(11, 11).toBeColor("#ffffffff", 3);
    scene.expectPixel(28, 28).toBeColor("#ffffffff", 3);
    // currentColor herdado da regra CSS do PROPRIO `<svg>`: o mesmo desenho, duas tintas, um raster so
    scene.expectPixel(70, 20).toBeColor("#0000ffff", 3);
    scene.expectPixel(100, 20).toBeColor("#00aa00ff", 3);
    // o canto da caixa do circulo fica fora do circulo
    scene.expectPixel(61, 11).toBeColor("#ffffffff", 3);
  });
}

pixelsScene("macos", 1);
pixelsScene("macos", 2);
pixelsScene("android", 1);

describeScene("SvgLayoutBox", scene => {
  scene.env({ platform: "android", viewport: { width: 240, height: 200, density: 1 }, backend: "software-reference" });
  scene.css(`
    #attr { display: block; }
    #row { display: flex; flex-direction: row; width: 200px; gap: 10px; align-items: flex-start; }
    #w { width: 48px; }
    #h { height: 30px; }
    #both { width: 40px; height: 10px; }
  `);
  scene.root(() => (
    <div id="host">
      <svg id="attr" width="24" height="12" viewBox="0 0 24 12">
        <path d="M0 0L24 12" stroke="#000000" />
      </svg>
      <div id="row">
        <svg id="w" viewBox="0 0 24 12">
          <rect width="24" height="12" />
        </svg>
        <svg id="h" viewBox="0 0 24 12">
          <rect width="24" height="12" />
        </svg>
        <svg id="both" viewBox="0 0 24 12">
          <rect width="24" height="12" />
        </svg>
      </div>
    </div>
  ));

  // atributos width/height definem a caixa; os filhos (path) nao viram caixas
  scene.expectLayout("#attr").toMatchBox({ x: 0, y: 0, width: 24, height: 12 });
  // so `width` no CSS: a altura vem da proporcao intrinseca do viewBox (2:1)
  scene.expectLayout("#w").toMatchBox({ x: 0, y: 12, width: 48, height: 24 });
  // so `height`: a largura vem da proporcao
  scene.expectLayout("#h").toMatchBox({ x: 58, y: 12, width: 60, height: 30 });
  // os dois definidos: valem os dois (o desenho se ajusta dentro, `meet`)
  scene.expectLayout("#both").toMatchBox({ x: 128, y: 12, width: 40, height: 10 });
});

// 2x e NITIDO: a borda do retangulo (x = 5,25 css) cai no meio do pixel fisico; um raster 1x esticado daria 75% nos dois pixels vizinhos.
describeScene("SvgSharp2x", scene => {
  scene.env({ platform: "macos", viewport: { width: 40, height: 40, density: 2 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #tela { width: 40px; height: 40px; background-color: #ffffff; }
    #s { position: absolute; left: 0; top: 0; width: 20px; height: 20px; }
  `);
  scene.root(() => (
    <div id="tela">
      <svg id="s" viewBox="0 0 20 20">
        <rect x="5.25" y="5" width="9.5" height="10" fill="#ff0000" />
      </svg>
    </div>
  ));
  // css 5.0..5.5 = pixel fisico 10: cobertura 50% (vermelho + branco = #ff8080); css 5.5..6 = pixel 11: cheio
  scene.expectPixel(5, 10).toBeColor("#ff8080ff", 6);
  scene.expectPixel(5.5, 10).toBeColor("#ff0000ff", 3);
  scene.expectPixel(4.5, 10).toBeColor("#ffffffff", 3);
});

// `currentColor` por CLASSE e por `:hover` do ANCESTRAL: a cor chega como tinta do comando, sem raster novo.
describeScene("SvgCurrentColorReacts", scene => {
  scene.env({ platform: "macos", viewport: { width: 80, height: 40, density: 1 }, backend: "software-reference", inset: 0, renderMode: "incremental" });
  scene.css(`
    #tela { width: 80px; height: 40px; background-color: #ffffff; }
    #btn { position: absolute; left: 0; top: 0; width: 40px; height: 40px; color: #0000ff; }
    #btn:hover { color: #ff0000; }
    #ico { width: 40px; height: 40px; }
  `);
  scene.root(() => (
    <div id="tela">
      <div id="btn">
        <svg id="ico" viewBox="0 0 40 40">
          <rect width="40" height="40" fill="currentColor" />
        </svg>
      </div>
    </div>
  ));
  scene.expectPixel(20, 20).toBeColor("#0000ffff", 3);
  scene.action("hover", action => {
    action.hover("#btn");
    action.expectPixelToBeColor(20, 20, "#ff0000ff", 3);
  });
  scene.action("sair", action => {
    action.pointerLeave();
    action.expectPixelToBeColor(20, 20, "#0000ffff", 3);
  });
  // trocar a cor NAO cria textura nem rasteriza de novo (a tinta e a cor do comando)
  scene.expectPerformance().toRespect({ pictureUploads: 0 });
  console.log("SVG_CURRENT_COLOR_NO_NEW_RASTER ok");
});

// Hit-test na caixa do `<svg>` (o onClick vem do proprio elemento) e as formas filhas NAO sao alvo nem caixa.
describeScene("SvgHitTest", scene => {
  scene.env({ platform: "macos", viewport: { width: 80, height: 40, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #tela { width: 80px; height: 40px; background-color: #ffffff; }
    #ico { position: absolute; left: 10px; top: 10px; width: 20px; height: 20px; }
  `);
  scene.root(() => (
    <div id="tela">
      <svg id="ico" viewBox="0 0 20 20">
        <path d="M0 0H20V20H0Z" fill="#00aa00" />
        <g>
          <circle cx="10" cy="10" r="3" fill="#ffffff" />
        </g>
      </svg>
    </div>
  ));
  scene.expectHitTestToBe({ x: 20, y: 20 }, "#ico");
  scene.expectHitTestToBe({ x: 5, y: 5 }, "#tela");
  scene.expectPixel(12, 12).toBeColor("#00aa00ff", 3);
  scene.expectPixel(20, 20).toBeColor("#ffffffff", 3);
});

console.log("TS_NATIVE_UI_SVG_RENDER_DONE");
