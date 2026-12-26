import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { signal } from "@meedwire/ts-native-ui";
import { describeScene, NTUI_INPUT_KEY_TAB } from "@meedwire/ts-native-ui-test/scene-api";

// CONTROLES DE FORMULARIO (checkbox, radio, label), contra o W3C/HTML:
// tamanho e margem padrao medidos no Chrome (13x13; margem 3 3 3 4 no checkbox, 3 3 0 5 no radio), alternancia por
// clique, radio exclusivo por `name`, `<label>` que encaminha o clique, `disabled` ignorado, `onChange` com
// `event.target.checked`, espaco com o controle focado, e `:checked`/`:disabled`/`[type]` casando.
const changes = signal<number>(0);
const lastChecked = signal<string>("-");
const lastName = signal<string>("-");
const controlled = signal<boolean>(false);
const inputs = signal<number>(0);

describeScene("SceneFormControls", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 300, height: 200, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0.5,
  });

  scene.css(`
    #root { display: block; width: 300px; height: 200px; background-color: #050505; }
    .row { display: flex; align-items: flex-start; height: 24px; }
    #st { appearance: none; width: 20px; height: 20px; margin: 0; background-color: #222222; }
    #st:checked { background-color: #ff0000; }
    #nat:checked { width: 20px; }
    #ctl { margin: 0; }
    #ctl:checked { width: 30px; }
    input[type=radio]:checked { width: 20px; }
    #dis:checked { width: 40px; }
    #lc:checked, #lf:checked { width: 26px; }
    #acc { accent-color: #16a34a; }
    #wrap { display: block; width: 33px; height: 19px; }
    #lbl { display: inline-block; width: 40px; height: 14px; }
  `);

  scene.root(() => (
    <div id="root">
      <div className="row">
        <input id="nat" type="checkbox" onChange={event => {
          changes.update(value => value + 1);
          lastChecked.set(event.target.checked ? "on" : "off");
          lastName.set(event.target.name);
        }} />
        <input id="rad1" type="radio" name="g" />
        <input id="rad2" type="radio" name="g" defaultChecked={true} />
      </div>
      <div className="row">
        <input id="st" type="checkbox" />
        <input id="dis" type="checkbox" disabled={true} />
        <input id="ctl" type="checkbox" checked={controlled} onChange={event => { controlled.set(event.target.checked); }} />
      </div>
      <div className="row">
        <label id="wrap"><input id="lc" type="checkbox" /></label>
        <label id="lbl" htmlFor="lf"></label>
        <input id="lf" type="checkbox" />
      </div>
      <div className="row">
        <input id="def" type="checkbox" defaultChecked={true} />
        <input id="acc" type="checkbox" defaultChecked={true} />
      </div>
    </div>
  ));

  // Padroes do UA, medidos no Chrome headless.
  scene.expectLayout("#nat").toMatchBox({ x: 4, y: 3, width: 13, height: 13 });
  scene.expectLayout("#rad1").toMatchBox({ x: 25, y: 3, width: 13, height: 13 });
  scene.expectLayout("#st").toMatchBox({ x: 0, y: 24, width: 20, height: 20 });

  // Aparencia nativa marcada: fundo e borda no azul padrao; `accent-color` troca o azul.
  scene.expectPaint().toContainCommands([
    { op: "drawRoundedRect", selector: "#def", color: "#0075ff" },
    { op: "drawRoundedRect", selector: "#acc", color: "#16a34a" },
  ]);

  scene.action("clicar alterna e onChange recebe o valor novo", action => {
    console.log("ACT clicar alterna e onC");
    action.click("#nat");
    action.expectDispatch().toMatch({ handled: true, target: "#nat" });
    action.expectLayout("#nat").toMatchBox({ x: 4, y: 3, width: 20, height: 13 });
    if (changes.get() !== 1 || lastChecked.get() !== "on") throw new Error("onChange: " + changes.get() + " " + lastChecked.get());
    action.click("#nat");
    if (changes.get() !== 2 || lastChecked.get() !== "off") throw new Error("onChange 2: " + changes.get() + " " + lastChecked.get());
    action.expectLayout("#nat").toMatchBox({ x: 4, y: 3, width: 13, height: 13 });
  });

  scene.action("radio do mesmo name e exclusivo", action => {
    console.log("ACT radio do mesmo name ");
    // rad2 nasce marcado (defaultChecked): largura 20; rad1 desmarcado: 13.
    action.expectLayout("#rad1").toMatchBox({ x: 25, y: 3, width: 13, height: 13 });
    action.click("#rad1");
    action.expectLayout("#rad1").toMatchBox({ x: 25, y: 3, width: 20, height: 13 });
    // rad2 desmarcou: volta a 13 (x = 25 + 20 + 3 + 5).
    action.expectLayout("#rad2").toMatchBox({ x: 53, y: 3, width: 13, height: 13 });
    // clicar no marcado nao desmarca.
    action.click("#rad1");
    action.expectLayout("#rad1").toMatchBox({ x: 25, y: 3, width: 20, height: 13 });
  });

  scene.action("disabled ignora o clique", action => {
    console.log("ACT disabled ignora o cl");
    action.click("#dis");
    action.expectLayout("#dis").toMatchBox({ x: 24, y: 27, width: 13, height: 13 });
  });

  scene.action("controlado por signal so muda quando o app muda o signal", action => {
    console.log("ACT controlado por signa");
    action.click("#ctl");
    action.expectDispatch().toMatch({ handled: true, target: "#ctl" });
    console.log("CTL " + (controlled.get() ? "true" : "false"));
    if (!controlled.get()) throw new Error("controlled nao foi atualizado pelo onChange");
    action.expectLayout("#ctl").toMatchBox({ x: 40, y: 24, width: 30, height: 13 });
  });

  scene.action("label encaminha o clique ao controle (aninhado e por htmlFor)", action => {
    console.log("ACT label encaminha o cl");
    action.click("#wrap");
    // Dentro do label de bloco o checkbox esta numa linha (strut 17+4 da Roboto, baseline na borda inferior do checkbox):
    // y = 48 + 4, como no Chrome (caso `form-checkbox-in-block-line` da regua).
    action.expectLayout("#lc").toMatchBox({ x: 4, y: 52, width: 26, height: 13 });
    action.click("#lbl");
    action.expectLayout("#lf").toMatchBox({ x: 77, y: 51, width: 26, height: 13 });
  });

  console.log("SCENE_FORM_CONTROLS_DONE");
});
