import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { signal } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// A <select> and its list, compiled, a <fieldset> with its <legend> and an <input> with the suggestions of a <datalist>. `select.test.ts` of the engine has the rest; `fixtures/screens/html-select` compares the shut one with Chrome.
describeScene("A select and its list", scene => {
  scene.env({ platform: "macos", viewport: { width: 360, height: 420, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 360px; height: 420px; font-size: 16px; background: #ffffff; }
    select { display: block; width: 200px; height: 30px; }
    div { height: 20px; }
    #said { width: 10px; }
    #said.m { width: 150px; }
    fieldset { margin: 0; border: 2px solid; padding: 10px; }
    legend { padding: 0; width: 40px; height: 20px; }
    #in { width: 30px; }
    input { display: block; width: 100px; height: 20px; margin: 0; }
    #suggested { background: #ff0000; height: 20px; }
  `);
  const fruit = signal("a");
  scene.root(() => (
    <div id="page">
      <select id="fruit" value={fruit.get()} onChange={(event) => { fruit.set(event.value ?? ""); }}>
        <optgroup label="fruit">
          <option id="apple" value="a">apple</option>
          <option id="mango" value="m">mango</option>
        </optgroup>
      </select>
      <div id="said" className={fruit.get()} />
      <fieldset id="set"><legend id="legend">t</legend><div id="in" /></fieldset>
      <input id="typed" list="names" onChange={(event) => { fruit.set(event.value ?? ""); }} />
      <datalist id="names"><option id="suggested" value="z" /></datalist>
    </div>
  ));
  scene.expectLayout("#fruit").toMatchBox({ x: 0, y: 0, width: 200, height: 30 });
  scene.action("it opens", action => { action.click("#fruit"); });
  scene.expectLayout("#said").toMatchBox({ x: 0, y: 30, width: 10, height: 20 });
  scene.action("one is chosen", action => { action.click("#mango"); });
  scene.expectLayout("#said").toMatchBox({ x: 0, y: 30, width: 150, height: 20 });
  scene.expectLayout("#legend").toMatchBox({ x: 12, y: 50, width: 40, height: 20 });
  scene.expectLayout("#in").toMatchBox({ x: 12, y: 80, width: 30, height: 20 });
  scene.action("the suggestions are under the field", action => { action.click("#typed"); });
  scene.expectPixel(50, 148).toBeColor("#ff0000", 0);
  scene.action("one is taken", action => { action.click("#suggested"); });
  scene.expectLayout("#said").toMatchBox({ x: 0, y: 30, width: 10, height: 20 });
});

console.log("TS_NATIVE_UI_SCENE_SELECT_DONE");
