import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// Resolvedor de valores do CSS (CSS Values 4, Custom Properties 1, Sizing 4): calc()/min()/max()/clamp(),
// vmin/vmax, var(), aspect-ratio, inset e !important. Os numeros esperados sao os do Chrome (a mesma
// medicao do harness fixtures/screens/css-conformance); aqui o fluxo e o da Scene API, sem stub.

describeScene("CssValuesCalcContract", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 400, height: 300, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0,
  });

  scene.html(`
    <div id="p">
      <div id="percent"></div>
      <div id="nested"></div>
      <div id="em"></div>
      <div id="viewport"></div>
      <div id="vmin"></div>
      <div id="min"></div>
      <div id="max"></div>
      <div id="clamp-low"></div>
      <div id="clamp-high"></div>
      <div id="invalid"></div>
    </div>
  `);

  scene.css(`
    #p { width: 400px; font-size: 20px; }
    #percent { width: calc(100% - 40px); height: 10px; }
    #nested { width: calc((100% - 40px) / 2 + 10px); height: calc(10px * 3); }
    #em { width: calc(2em + 10px); height: 10px; }
    #viewport { width: calc(50vw - 20px); height: 10px; }
    #vmin { width: 10vmin; height: 10vmax; }
    #min { width: min(50%, 150px); height: 10px; }
    #max { width: max(10%, 100px); height: 10px; }
    #clamp-low { width: clamp(100px, 10%, 300px); height: 10px; }
    #clamp-high { width: clamp(100px, 90%, 300px); height: 10px; }
    #invalid { width: 100px; width: calc(1px+2px); height: 10px; }
  `);

  scene.expectLayout("#percent").toMatchBox({ x: 0, y: 0, width: 360, height: 10 });
  scene.expectLayout("#nested").toMatchBox({ x: 0, y: 10, width: 190, height: 30 });
  scene.expectLayout("#em").toMatchBox({ x: 0, y: 40, width: 50, height: 10 });
  scene.expectLayout("#viewport").toMatchBox({ x: 0, y: 50, width: 180, height: 10 });
  scene.expectLayout("#vmin").toMatchBox({ x: 0, y: 60, width: 30, height: 40 });
  scene.expectLayout("#min").toMatchBox({ x: 0, y: 100, width: 150, height: 10 });
  scene.expectLayout("#max").toMatchBox({ x: 0, y: 110, width: 100, height: 10 });
  scene.expectLayout("#clamp-low").toMatchBox({ x: 0, y: 120, width: 100, height: 10 });
  scene.expectLayout("#clamp-high").toMatchBox({ x: 0, y: 130, width: 300, height: 10 });
  scene.expectLayout("#invalid").toMatchBox({ x: 0, y: 140, width: 100, height: 10 });
});

describeScene("CssValuesVarContract", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 400, height: 300, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0,
  });

  scene.html(`
    <div id="p">
      <div id="inherited"></div>
      <div id="fallback"></div>
      <div id="mid"><div id="overridden"></div></div>
      <div id="in-calc"></div>
      <div id="chain"></div>
      <div id="cycle"></div>
      <div id="shorthand"></div>
      <div id="case"></div>
    </div>
  `);

  scene.css(`
    #p { --w: 100px; --gap: 10px; --a: 50px; --b: var(--a); --x: var(--y); --y: var(--x); --m: 15px; --W: 70px; --w: 100px; width: 400px; }
    #mid { --w: 30px; }
    #inherited { width: var(--w); height: 10px; }
    #fallback { width: var(--missing, 60px); height: 10px; }
    #overridden { width: var(--w); height: 10px; }
    #in-calc { width: calc(100% - var(--gap) * 2); height: 10px; }
    #chain { width: var(--b); height: 10px; }
    #cycle { width: 100px; width: var(--x); height: 10px; }
    #shorthand { margin: 0 0 0 var(--m); height: 10px; }
    #case { width: var(--W); height: 10px; }
  `);

  scene.expectLayout("#inherited").toMatchBox({ x: 0, y: 0, width: 100, height: 10 });
  scene.expectLayout("#fallback").toMatchBox({ x: 0, y: 10, width: 60, height: 10 });
  scene.expectLayout("#overridden").toMatchBox({ x: 0, y: 20, width: 30, height: 10 });
  scene.expectLayout("#in-calc").toMatchBox({ x: 0, y: 30, width: 380, height: 10 });
  scene.expectLayout("#chain").toMatchBox({ x: 0, y: 40, width: 50, height: 10 });
  // Ciclo: invalido no tempo de valor computado => width auto (preenche o pai); o 100px anterior NAO volta.
  scene.expectLayout("#cycle").toMatchBox({ x: 0, y: 50, width: 400, height: 10 });
  scene.expectLayout("#shorthand").toMatchBox({ x: 15, y: 60, width: 385, height: 10 });
  scene.expectLayout("#case").toMatchBox({ x: 0, y: 70, width: 70, height: 10 });
});

describeScene("CssValuesAspectRatioInsetImportantContract", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 400, height: 300, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0,
  });

  scene.html(`
    <div id="p">
      <div id="ratio"></div>
      <div id="fraction"></div>
      <div id="border-box"></div>
      <div id="min-height"></div>
      <div id="height-wins"></div>
      <div id="important" class="k"></div>
      <div id="spaced-important"></div>
    </div>
    <div id="box"><div id="stretched"></div><div id="shifted"></div></div>
    <div id="row"><div id="flex-item"></div></div>
  `);

  scene.css(`
    #p { width: 400px; }
    #ratio { width: 100px; aspect-ratio: 2; }
    #fraction { width: 160px; aspect-ratio: 16 / 9; }
    #border-box { width: 100px; box-sizing: border-box; padding: 10px; aspect-ratio: 2; }
    #min-height { width: 100px; aspect-ratio: 2; min-height: 80px; }
    #height-wins { width: 100px; height: 20px; aspect-ratio: 2; }
    #important { width: 100px; height: 10px; }
    .k { width: 50px !important; }
    #spaced-important { width: 50px ! important; width: 100px; height: 10px; }
    #box { position: relative; width: 200px; height: 100px; margin-top: 300px; }
    #stretched { position: absolute; inset: 10px 20px; }
    #shifted { position: relative; inset: 5px 0 0 7px; width: 10px; height: 10px; }
    #row { display: flex; }
    #flex-item { height: 50px; aspect-ratio: 2; }
  `);

  scene.expectLayout("#ratio").toMatchBox({ x: 0, y: 0, width: 100, height: 50 });
  scene.expectLayout("#fraction").toMatchBox({ x: 0, y: 50, width: 160, height: 90 });
  scene.expectLayout("#border-box").toMatchBox({ x: 0, y: 140, width: 100, height: 50 });
  scene.expectLayout("#min-height").toMatchBox({ x: 0, y: 190, width: 100, height: 80 });
  scene.expectLayout("#height-wins").toMatchBox({ x: 0, y: 270, width: 100, height: 20 });
  scene.expectLayout("#important").toMatchBox({ x: 0, y: 290, width: 50, height: 10 });
  scene.expectLayout("#spaced-important").toMatchBox({ x: 0, y: 300, width: 50, height: 10 });
  scene.expectLayout("#stretched").toMatchBox({ x: 20, y: 620, width: 160, height: 80 });
  scene.expectLayout("#shifted").toMatchBox({ x: 7, y: 615, width: 10, height: 10 });
  scene.expectLayout("#flex-item").toMatchBox({ x: 0, y: 710, width: 100, height: 50 });
});

console.log("TS_NATIVE_UI_SCENE_CSS_VALUES_CONTRACT_DONE");
