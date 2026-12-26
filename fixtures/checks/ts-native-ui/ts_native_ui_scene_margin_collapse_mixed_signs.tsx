import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// CSS 2.1 §8.3.1: o conjunto de margens adjacentes colapsa em max(positivas) + min(negativas)
// (nao aos pares), e um bloco VAZIO e transparente: no meio de irmaos suas margens colapsam
// por dentro e como PRIMEIRO filho a margem dele e a do proximo irmao escapam para o pai.
// Valores medidos no Chrome (fixtures/screens/css-conformance, casos `flow-margin-*`).
function mixed(mode: "scratch" | "incremental"): void {
  const env = {
    platform: "android" as const,
    viewport: { width: 400, height: 300, density: 1 },
    backend: "software-reference" as const,
    renderMode: mode,
    inset: 0,
    tolerance: 0,
  };

  // {20,-15,10} (irmao, pai, filho): max + min = 20 - 15 = 5
  describeScene("MarginMixedChain3_" + mode, scene => {
    scene.env(env);
    scene.html(`<div id="screen"><div id="a"></div><div id="p"><div id="c"></div></div></div>`);
    scene.css(`#screen { width: 400px; } #a { height: 10px; margin-bottom: 20px; } #p { margin-top: -15px; } #c { height: 10px; margin-top: 10px; }`);
    scene.expectLayout("#p").toMatchBox({ x: 0, y: 15, width: 400, height: 10 });
    scene.expectLayout("#c").toMatchBox({ x: 0, y: 15, width: 400, height: 10 });
  });

  // pai, filho e neto: {20,-15,10,30} = 30 - 15 = 15 abaixo do irmao
  describeScene("MarginMixedNested_" + mode, scene => {
    scene.env(env);
    scene.html(`<div id="screen"><div id="a"></div><div id="p"><div id="c"><div id="g"></div></div></div></div>`);
    scene.css(
      `#screen { width: 400px; } #a { height: 10px; margin-bottom: 20px; } #p { margin-top: -15px; } #c { margin-top: 10px; } #g { height: 10px; margin-top: 30px; }`,
    );
    scene.expectLayout("#p").toMatchBox({ x: 0, y: 25, width: 400, height: 10 });
    scene.expectLayout("#c").toMatchBox({ x: 0, y: 25, width: 400, height: 10 });
    scene.expectLayout("#g").toMatchBox({ x: 0, y: 25, width: 400, height: 10 });
  });

  // bloco vazio com margens de sinais opostos: {20,30,-10,5} = 30 - 10 = 20
  describeScene("MarginMixedEmptyOpposite_" + mode, scene => {
    scene.env(env);
    scene.html(`<div id="screen"><div id="a"></div><div id="e"></div><div id="n"></div></div>`);
    scene.css(
      `#screen { width: 400px; } #a { height: 10px; margin-bottom: 20px; } #e { margin-top: 30px; margin-bottom: -10px; } #n { height: 10px; margin-top: 5px; }`,
    );
    scene.expectLayout("#e").toMatchBox({ x: 0, y: 40, width: 400, height: 0 });
    scene.expectLayout("#n").toMatchBox({ x: 0, y: 30, width: 400, height: 10 });
  });

  // irmaos +12, vazio (-8, +6), +4: {12,-8,6,4} = 12 - 8 = 4
  describeScene("MarginMixedThroughEmpty_" + mode, scene => {
    scene.env(env);
    scene.html(`<div id="screen"><div id="a"></div><div id="e"></div><div id="b"></div></div>`);
    scene.css(
      `#screen { width: 400px; } #a { height: 10px; margin-bottom: 12px; } #e { margin-top: -8px; margin-bottom: 6px; } #b { height: 10px; margin-top: 4px; }`,
    );
    scene.expectLayout("#e").toMatchBox({ x: 0, y: 14, width: 400, height: 0 });
    scene.expectLayout("#b").toMatchBox({ x: 0, y: 14, width: 400, height: 10 });
  });

  // vazio como PRIMEIRO filho: {5,20,10,7} escapa para o pai (tudo em y=20)
  describeScene("MarginMixedEmptyFirstChild_" + mode, scene => {
    scene.env(env);
    scene.html(`<div id="screen"><div id="p"><div id="e"></div><div id="c"></div></div></div>`);
    scene.css(`#screen { width: 400px; } #p { margin-top: 5px; } #e { margin-top: 20px; margin-bottom: 10px; } #c { height: 10px; margin-top: 7px; }`);
    scene.expectLayout("#p").toMatchBox({ x: 0, y: 20, width: 400, height: 10 });
    scene.expectLayout("#e").toMatchBox({ x: 0, y: 20, width: 400, height: 0 });
    scene.expectLayout("#c").toMatchBox({ x: 0, y: 20, width: 400, height: 10 });
  });

  // margem inferior NEGATIVA do ultimo filho escapa e junta com a do pai e a do irmao: {-10,20,5} = 10
  describeScene("MarginMixedLastChildEscape_" + mode, scene => {
    scene.env(env);
    scene.html(`<div id="screen"><div id="p"><div id="a"></div></div><div id="n"></div></div>`);
    scene.css(`#screen { width: 400px; } #p { margin-bottom: 20px; } #a { height: 30px; margin-bottom: -10px; } #n { height: 10px; margin-top: 5px; }`);
    scene.expectLayout("#p").toMatchBox({ x: 0, y: 0, width: 400, height: 30 });
    scene.expectLayout("#n").toMatchBox({ x: 0, y: 40, width: 400, height: 10 });
  });
}

mixed("scratch");
mixed("incremental");

console.log("TS_NATIVE_UI_SCENE_MARGIN_COLLAPSE_MIXED_SIGNS_DONE");
