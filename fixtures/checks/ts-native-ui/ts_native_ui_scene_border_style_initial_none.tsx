import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// border-style inicial = none: largura usada 0 (nao ocupa espaco, nao pinta) ate
// que um estilo seja declarado, por lado.
describeScene("BorderStyleInitialNone", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 300, height: 300, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0,
  });

  scene.html(`
    <div id="screen">
      <div id="width-only" class="box"></div>
      <div id="shorthand-no-style" class="box"></div>
      <div id="width-then-style" class="box"></div>
      <div id="bottom-only" class="box"></div>
      <div id="side-style-others-width" class="box"></div>
      <div id="shorthand-solid" class="box"></div>
      <div id="shorthand-none" class="box"></div>
      <div id="bottom-zero" class="box"></div>
    </div>
  `);

  scene.css(`
    #screen { display: block; width: 300px; height: 300px; color: #13579b; }
    .box { display: block; width: 40px; height: 10px; }
    #width-only { border-width: 6px; border-color: #334455; }
    #shorthand-no-style { border: 3px #334455; }
    #width-then-style { border-width: 4px; border-style: solid; }
    #bottom-only { border-bottom: 2px solid #334455; }
    #side-style-others-width { border-width: 5px; border-top-style: solid; }
    #shorthand-solid { border: 3px solid #334455; }
    #shorthand-none { border: 3px none #334455; }
    #bottom-zero { border-bottom: 0px solid #334455; }
  `);

  scene.expectLayout("#width-only").toMatchBox({ x: 0, y: 0, width: 40, height: 10 });
  scene.expectLayout("#shorthand-no-style").toMatchBox({ x: 0, y: 10, width: 40, height: 10 });
  scene.expectLayout("#width-then-style").toMatchBox({ x: 0, y: 20, width: 48, height: 18 });
  scene.expectLayout("#bottom-only").toMatchBox({ x: 0, y: 38, width: 40, height: 12 });
  scene.expectLayout("#side-style-others-width").toMatchBox({ x: 0, y: 50, width: 40, height: 15 });
  scene.expectLayout("#shorthand-solid").toMatchBox({ x: 0, y: 65, width: 46, height: 16 });
  scene.expectLayout("#shorthand-none").toMatchBox({ x: 0, y: 81, width: 40, height: 10 });
  scene.expectLayout("#bottom-zero").toMatchBox({ x: 0, y: 91, width: 40, height: 10 });
});

console.log("TS_NATIVE_UI_SCENE_BORDER_STYLE_INITIAL_NONE_DONE");
