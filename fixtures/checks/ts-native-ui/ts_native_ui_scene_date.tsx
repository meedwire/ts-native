import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { signal } from "@meedwire/ts-native-ui";
import { describeScene, NTUI_INPUT_KEY_DOWN, NTUI_INPUT_KEY_ENTER, NTUI_INPUT_KEY_RIGHT } from "@meedwire/ts-native-ui-test/scene-api";
import { useDates } from "@meedwire/ts-native-ui-engine/box-tree/dates";

// A date and a time field, compiled: the calendar opens, the arrows walk and Enter takes a day; an hour is written part by part. `dates.test.ts` of
// the engine has the rest; `fixtures/screens/html-date` compares the shut fields with Chrome. The words are those of pt-BR, as the app takes them.
useDates("22/11/2023", "23:00", "janeiro,fevereiro,março,abril,maio,junho,julho,agosto,setembro,outubro,novembro,dezembro", "D,S,T,Q,Q,S,S");

describeScene("A date field and its calendar", scene => {
  scene.env({ platform: "macos", viewport: { width: 360, height: 420, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 360px; height: 420px; font-size: 16px; background: #ffffff; }
    input { display: block; width: 200px; height: 30px; margin: 0; border: 0; padding: 0; }
    div { height: 20px; width: 10px; }
  `);
  const day = signal("2026-03-10"), time = signal(""), left = signal(0);
  scene.root(() => (
    <div id="page" style={{ width: 360, height: 420 }}>
      <input id="day" type="date" value={day.get()} onChange={(event) => { day.set(event.value ?? ""); }} />
      <div id="said" style={{ width: day.get() === "2026-03-18" ? 150 : 20 }} />
      <input id="time" type="time" value={time.get()} onChange={(event) => { time.set(event.value ?? ""); }} onBlur={() => { left.set(1); }} />
      <div id="when" style={{ width: time.get() === "14:05" ? 150 : time.get() === "15:05" ? 90 : 20 }} />
      <div id="left" style={{ width: left.get() === 1 ? 150 : 20 }} />
    </div>
  ));
  scene.expectLayout("#said").toMatchBox({ x: 0, y: 30, width: 20, height: 20 });
  // A week and a day ahead of the 10th.
  scene.action("the calendar opens and a day is taken", action => { action.click("#day"); action.key(NTUI_INPUT_KEY_DOWN); action.key(NTUI_INPUT_KEY_RIGHT); action.key(NTUI_INPUT_KEY_ENTER); });
  scene.expectLayout("#said").toMatchBox({ x: 0, y: 30, width: 150, height: 20 });
  scene.action("an hour is written", action => { action.click("#time"); action.type("1405"); });
  scene.expectLayout("#when").toMatchBox({ x: 0, y: 80, width: 150, height: 20 });
  // One row up with a finger, after the 8 px that say it scrolls: 15 is where 14 was.
  scene.action("the hours go with a finger, and what is seen is taken", action => {
    action.finger("down", { x: 28, y: 180 }); action.finger("move", { x: 28, y: 160 }); action.finger("move", { x: 28, y: 144 }); action.advanceTime(300); action.finger("up", { x: 28, y: 144 });
    action.advanceTime(300); action.finger("down", { x: 28, y: 100 }); action.finger("up", { x: 28, y: 100 });
  });
  scene.expectLayout("#when").toMatchBox({ x: 0, y: 80, width: 90, height: 20 });
  // The first touch beside the clock shuts it; the second is over what listens to nothing, and takes the focus.
  scene.action("a finger beside the field leaves it", action => { for (let i = 0; i < 2; i++) { action.finger("down", { x: 300, y: 400 }); action.finger("up", { x: 300, y: 400 }); action.advanceTime(300); } });
  scene.expectLayout("#left").toMatchBox({ x: 0, y: 100, width: 150, height: 20 });
});

console.log("TS_NATIVE_UI_SCENE_DATE_DONE");
