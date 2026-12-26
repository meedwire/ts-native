import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// CSS 2.1 §8.3.1 em fluxo de bloco: irmaos, pai/primeiro filho, pai/ultimo filho,
// blocos vazios (colapso "por dentro"), display:none transparente, correntes de
// primeiro filho, barreiras (padding, overflow, altura) e flex (nao colapsa). Os
// valores sao os do Chrome (fixtures/screens/css-conformance, oraculo CDP).
function margins(mode: "scratch" | "incremental"): void {
  describeScene("MarginCollapse_" + mode, scene => {
    scene.env({
      platform: "android",
      viewport: { width: 400, height: 1200, density: 1 },
      backend: "software-reference",
      renderMode: mode,
      inset: 0,
      tolerance: 0,
    });

    scene.html(`
      <div id="screen">
        <div id="sib-a"></div><div id="sib-b"></div>
        <div id="spacer1"></div>
        <div id="pf"><div id="pf-a"></div></div>
        <div id="spacer2"></div>
        <div id="pl"><div id="pl-a"></div></div><div id="pl-n"></div>
        <div id="e-a"></div><div id="e-e"></div><div id="e-b"></div>
        <div id="n-a"></div><div id="n-x"></div><div id="n-b"></div>
        <div id="c-s"></div><div id="c-p"><div id="c-q"><div id="c-a"></div></div></div>
        <div id="pad"><div id="pad-a"></div></div><div id="pad-n"></div>
        <div id="ov"><div id="ov-a"></div></div><div id="ov-n"></div>
        <div id="hh"><div id="hh-a"></div></div><div id="hh-n"></div>
        <div id="fx"><div id="fx-a"></div><div id="fx-b"></div></div>
        <div id="label">Texto</div><div id="after-label"></div>
      </div>
    `);

    scene.css(`
      #screen { width: 400px; }
      #sib-a { height: 30px; margin-bottom: 20px; } #sib-b { height: 30px; margin-top: 30px; }
      #spacer1 { height: 10px; margin-bottom: 5px; }
      #pf { margin-top: 15px; } #pf-a { height: 30px; margin-top: 20px; }
      #spacer2 { height: 10px; }
      #pl { margin-bottom: 5px; } #pl-a { height: 30px; margin-bottom: 20px; } #pl-n { height: 10px; margin-top: 8px; }
      #e-a { height: 10px; margin-bottom: 20px; } #e-e { margin-top: 5px; margin-bottom: 30px; } #e-b { height: 10px; margin-top: 10px; }
      #n-a { height: 10px; margin-bottom: 20px; } #n-x { display: none; margin: 50px 0; } #n-b { height: 10px; margin-top: 30px; }
      #c-s { height: 10px; } #c-p { margin-top: 10px; } #c-q { margin-top: 20px; } #c-a { height: 30px; margin-top: 30px; }
      #pad { padding: 1px 0; margin-top: 15px; } #pad-a { height: 30px; margin: 20px 0; } #pad-n { height: 10px; }
      #ov { overflow: hidden; margin-top: 15px; } #ov-a { height: 30px; margin: 20px 0; } #ov-n { height: 10px; }
      #hh { height: 50px; margin-bottom: 5px; } #hh-a { height: 30px; margin-bottom: 20px; } #hh-n { height: 10px; margin-top: 8px; }
      #fx { display: flex; flex-direction: column; } #fx-a { height: 10px; margin-bottom: 20px; } #fx-b { height: 10px; margin-top: 30px; }
      #label { font-size: 20px; line-height: 24px; margin: 1em 0 12px; }
      #after-label { height: 10px; margin-top: 8px; }
    `);

    // irmaos: max(20, 30) = 30
    scene.expectLayout("#sib-a").toMatchBox({ x: 0, y: 0, width: 400, height: 30 });
    scene.expectLayout("#sib-b").toMatchBox({ x: 0, y: 60, width: 400, height: 30 });
    scene.expectLayout("#spacer1").toMatchBox({ x: 0, y: 90, width: 400, height: 10 });
    // pai/primeiro filho: max(5, 15, 20) = 20 escapa para o pai
    scene.expectLayout("#pf").toMatchBox({ x: 0, y: 120, width: 400, height: 30 });
    scene.expectLayout("#pf-a").toMatchBox({ x: 0, y: 120, width: 400, height: 30 });
    scene.expectLayout("#spacer2").toMatchBox({ x: 0, y: 150, width: 400, height: 10 });
    // pai/ultimo filho: max(20, 5, 8) = 20
    scene.expectLayout("#pl").toMatchBox({ x: 0, y: 160, width: 400, height: 30 });
    scene.expectLayout("#pl-n").toMatchBox({ x: 0, y: 210, width: 400, height: 10 });
    // bloco vazio colapsa por dentro: 20, 5, 30, 10 -> 30
    scene.expectLayout("#e-a").toMatchBox({ x: 0, y: 220, width: 400, height: 10 });
    scene.expectLayout("#e-e").toMatchBox({ x: 0, y: 250, width: 400, height: 0 });
    scene.expectLayout("#e-b").toMatchBox({ x: 0, y: 260, width: 400, height: 10 });
    // display:none nao gera caixa
    scene.expectLayout("#n-a").toMatchBox({ x: 0, y: 270, width: 400, height: 10 });
    scene.expectLayout("#n-b").toMatchBox({ x: 0, y: 310, width: 400, height: 10 });
    // corrente de primeiros filhos: max(10, 20, 30) = 30
    scene.expectLayout("#c-s").toMatchBox({ x: 0, y: 320, width: 400, height: 10 });
    scene.expectLayout("#c-p").toMatchBox({ x: 0, y: 360, width: 400, height: 30 });
    scene.expectLayout("#c-q").toMatchBox({ x: 0, y: 360, width: 400, height: 30 });
    scene.expectLayout("#c-a").toMatchBox({ x: 0, y: 360, width: 400, height: 30 });
    // padding separa pai e filho: nao colapsa
    scene.expectLayout("#pad").toMatchBox({ x: 0, y: 405, width: 400, height: 72 });
    scene.expectLayout("#pad-a").toMatchBox({ x: 0, y: 426, width: 400, height: 30 });
    scene.expectLayout("#pad-n").toMatchBox({ x: 0, y: 477, width: 400, height: 10 });
    // overflow:hidden (novo BFC): nao colapsa
    scene.expectLayout("#ov").toMatchBox({ x: 0, y: 502, width: 400, height: 70 });
    scene.expectLayout("#ov-a").toMatchBox({ x: 0, y: 522, width: 400, height: 30 });
    scene.expectLayout("#ov-n").toMatchBox({ x: 0, y: 572, width: 400, height: 10 });
    // altura explicita: a margem do ultimo filho nao escapa
    scene.expectLayout("#hh").toMatchBox({ x: 0, y: 582, width: 400, height: 50 });
    scene.expectLayout("#hh-n").toMatchBox({ x: 0, y: 640, width: 400, height: 10 });
    // item flex nunca colapsa
    scene.expectLayout("#fx").toMatchBox({ x: 0, y: 650, width: 400, height: 70 });
    scene.expectLayout("#fx-a").toMatchBox({ x: 0, y: 650, width: 400, height: 10 });
    scene.expectLayout("#fx-b").toMatchBox({ x: 0, y: 710, width: 400, height: 10 });
    // Texto direto separa as margens. A margem em em usa a fonte do próprio bloco.
    scene.expectLayout("#label").toMatchBox({ x: 0, y: 740, width: 400, height: 24 });
    scene.expectLayout("#after-label").toMatchBox({ x: 0, y: 776, width: 400, height: 10 });
  });
}

// Contêiner com clip: a margem do primeiro filho NAO escapa (novo BFC) e as linhas
// de altura fixa colapsam entre si (o caminho de corte por clip usa a mesma conta).
function scrollRows(mode: "scratch" | "incremental"): void {
  describeScene("MarginCollapseScroll_" + mode, scene => {
    scene.env({
      platform: "android",
      viewport: { width: 400, height: 300, density: 1 },
      backend: "software-reference",
      renderMode: mode,
      inset: 0,
      tolerance: 0,
    });
    scene.html(`
      <div id="list">
        <div id="r0" class="row"></div><div id="r1" class="row"></div><div id="r2" class="row"></div>
        <div id="r3" class="row"></div><div id="r4" class="row"></div><div id="r5" class="row"></div>
        <div id="r6" class="row"></div><div id="r7" class="row"></div>
      </div>
    `);
    scene.css(`
      #list { width: 400px; height: 100px; overflow: auto; }
      .row { height: 20px; margin: 10px 0; }
    `);
    scene.expectLayout("#r0").toMatchBox({ x: 0, y: 10, width: 400, height: 20 });
    scene.expectLayout("#r1").toMatchBox({ x: 0, y: 40, width: 400, height: 20 });
    scene.expectLayout("#r7").toMatchBox({ x: 0, y: 220, width: 400, height: 20 });
  });
}

margins("scratch");
margins("incremental");
scrollRows("scratch");
scrollRows("incremental");

console.log("TS_NATIVE_UI_SCENE_MARGIN_COLLAPSE_DONE");
