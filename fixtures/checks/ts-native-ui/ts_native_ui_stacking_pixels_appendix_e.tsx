import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// CSS 2.1 Apendice E em PIXELS (sem janela): o contrato de pintura que o motor tem de manter.
// Cada cena ordena camadas que se sobrepoem; a cor do pixel e a da camada de cima segundo a especificacao.

function paintScene(platform: "macos" | "android"): void {
  const env = { platform, viewport: { width: 240, height: 240, density: 1 }, backend: "software-reference" as const, inset: 0 };

  // 1) `relative` com z-index:auto pinta ACIMA do irmao em fluxo POSTERIOR que o sobrepoe (margem negativa).
  describeScene("PixelsRelativeAboveLaterFlow-" + platform, scene => {
    scene.env(env);
    scene.css(`
      #a { position: relative; width: 100px; height: 100px; background-color: #ff0000; }
      #b { margin-top: -50px; width: 100px; height: 100px; background-color: #0000ff; }
    `);
    scene.root(() => (
      <div id="tela">
        <div id="a" />
        <div id="b" />
      </div>
    ));
    scene.expectPixel(50, 25).toBeColor("#ff0000ff", 2);
    scene.expectPixel(50, 75).toBeColor("#ff0000ff", 2);
    scene.expectPixel(50, 125).toBeColor("#0000ffff", 2);
  });

  // 2) z-index negativo (abaixo do fluxo, acima do fundo do contexto), z-index positivo (acima de tudo).
  describeScene("PixelsNegativeAndPositiveZ-" + platform, scene => {
    scene.env(env);
    scene.css(`
      #ctx { position: relative; z-index: 0; width: 200px; height: 200px; background-color: #ffffff; }
      #neg { position: relative; z-index: -1; width: 100px; height: 100px; background-color: #00aa00; }
      #flow { margin-top: -60px; width: 100px; height: 100px; background-color: #0000ff; }
      #pos { position: relative; z-index: 1; margin-top: -80px; margin-left: 50px; width: 100px; height: 50px; background-color: #ff0000; }
    `);
    scene.root(() => (
      <div id="ctx">
        <div id="neg" />
        <div id="flow" />
        <div id="pos" />
      </div>
    ));
    // neg ocupa 0..100; flow sobe 60 (40..140) e cobre neg; pos (z:1) sobe 80 sobre o fluxo (60..110, x 50..150)
    scene.expectPixel(20, 20).toBeColor("#00aa00ff", 2);
    scene.expectPixel(20, 60).toBeColor("#0000ffff", 2);
    scene.expectPixel(100, 80).toBeColor("#ff0000ff", 2);
    scene.expectPixel(20, 150).toBeColor("#ffffffff", 2);
  });

  // 3) `transform` cria contexto e pinta como posicionado: acima do irmao em fluxo seguinte.
  describeScene("PixelsTransformContextAboveLaterFlow-" + platform, scene => {
    scene.env(env);
    scene.css(`
      #t { transform: translateX(0px); width: 100px; height: 100px; background-color: #ff0000; }
      #f { margin-top: -50px; width: 100px; height: 100px; background-color: #0000ff; }
    `);
    scene.root(() => (
      <div id="tela">
        <div id="t" />
        <div id="f" />
      </div>
    ));
    scene.expectPixel(50, 75).toBeColor("#ff0000ff", 2);
    scene.expectPixel(50, 125).toBeColor("#0000ffff", 2);
  });

  // 4) `absolute` filho de `relative` pinta ACIMA de conteudo em fluxo posterior (do pai do relativo).
  describeScene("PixelsAbsoluteOfRelativeAboveLaterFlow-" + platform, scene => {
    scene.env(env);
    scene.css(`
      #r { position: relative; width: 100px; height: 40px; background-color: #ffff00; }
      #abs { position: absolute; top: 0; left: 0; width: 100px; height: 100px; background-color: #00aa00; }
      #f { margin-top: 10px; width: 100px; height: 100px; background-color: #0000ff; }
    `);
    scene.root(() => (
      <div id="tela">
        <div id="r">
          <div id="abs" />
        </div>
        <div id="f" />
      </div>
    ));
    scene.expectPixel(50, 20).toBeColor("#00aa00ff", 2);
    scene.expectPixel(50, 80).toBeColor("#00aa00ff", 2);
    scene.expectPixel(50, 120).toBeColor("#0000ffff", 2);
  });

  // 5) Aninhado: o `relative` filho (b) fica acima do irmao em fluxo posterior (c) e o pai (a) acima do irmao (d) do pai;
  //    o `absolute` irmao ANTERIOR (e) pinta ABAIXO de b, pela ordem da arvore.
  describeScene("PixelsNestedPositionedTreeOrder-" + platform, scene => {
    scene.env(env);
    scene.css(`
      #a { position: relative; width: 120px; height: 120px; background-color: #ffff00; }
      #e { position: absolute; left: 50px; top: 10px; width: 20px; height: 10px; background-color: #00ff00; }
      #b { position: relative; width: 60px; height: 60px; background-color: #ff0000; }
      #c { margin-top: -30px; width: 60px; height: 60px; background-color: #0000ff; }
      #d { margin-top: -20px; width: 120px; height: 60px; background-color: #ff00ff; }
    `);
    scene.root(() => (
      <div id="tela">
        <div id="a">
          <div id="e" />
          <div id="b" />
          <div id="c" />
        </div>
        <div id="d" />
      </div>
    ));
    scene.expectPixel(30, 30).toBeColor("#ff0000ff", 2);
    scene.expectPixel(55, 15).toBeColor("#ff0000ff", 2);
    scene.expectPixel(65, 15).toBeColor("#00ff00ff", 2);
    scene.expectPixel(100, 30).toBeColor("#ffff00ff", 2);
    // c sobe 30 (30..90) mas b (posicionado) fica acima dele no trecho 30..60
    scene.expectPixel(30, 45).toBeColor("#ff0000ff", 2);
    scene.expectPixel(30, 75).toBeColor("#0000ffff", 2);
    // d (fluxo, margem -20) cobre a parte de baixo de a (100..120) mas a (posicionado) esta acima de d
    scene.expectPixel(100, 110).toBeColor("#ffff00ff", 2);
    scene.expectPixel(100, 150).toBeColor("#ff00ffff", 2);
  });
}

paintScene("macos");
paintScene("android");
console.log("TS_NATIVE_UI_STACKING_PIXELS_APPENDIX_E_DONE");
