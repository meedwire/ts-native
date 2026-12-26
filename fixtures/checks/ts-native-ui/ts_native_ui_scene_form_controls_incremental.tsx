import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// `checked` so troca COR (fundo/borda/marca), nao geometria: no modo incremental o quadro tem que sair por PATCH
// (recolor dos comandos), nao por rebuild, e o buffer incremental tem que ficar igual ao de um quadro do zero.
describeScene("SceneFormControlsIncremental", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 300, height: 200, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0.5,
    renderMode: "incremental",
  });

  scene.css(`
    #root { display: block; width: 300px; height: 200px; background-color: #050505; }
    .row { display: flex; align-items: flex-start; height: 24px; }
    #st { appearance: none; width: 20px; height: 20px; margin: 0; background-color: #222222; }
    #st:checked { background-color: #ff0000; }
  `);

  scene.root(() => (
    <div id="root">
      <div className="row">
        <input id="nat" type="checkbox" />
        <input id="rad" type="radio" name="g" />
      </div>
      <div className="row">
        <input id="st" type="checkbox" />
      </div>
    </div>
  ));

  scene.action("checkbox nativo: marcar recolore por patch", action => {
    action.click("#nat");
    action.expectFrame().toMatch({ parity: true });
    action.click("#nat");
    action.expectFrame().toMatch({ parity: true });
  });

  scene.action("radio e caixa estilizada: patch aplicado", action => {
    action.click("#rad");
    action.expectFrame().toMatch({ parity: true });
    action.click("#st");
    action.expectFrame().toMatch({ parity: true });
  });

  console.log("SCENE_FORM_CONTROLS_INCREMENTAL_DONE");
});
