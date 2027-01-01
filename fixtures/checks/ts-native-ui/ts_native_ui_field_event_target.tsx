import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { signal, type UIFieldEvent, type UIPointerEvent } from "@meedwire/ts-native-ui";
import { describeScene, NTUI_INPUT_KEY_ENTER, NTUI_INPUT_KEY_RIGHT } from "@meedwire/ts-native-ui-test/scene-api";
import { useDates } from "@meedwire/ts-native-ui-engine/box-tree/dates";

// What a page of the web writes: `event.target.value` of each kind of field, and `event.target.checked` of a box. `event.value` says the same.
useDates("22/11/2023", "23:00", "janeiro,fevereiro,março,abril,maio,junho,julho,agosto,setembro,outubro,novembro,dezembro", "D,S,T,Q,Q,S,S");

const name = signal(""), story = signal(""), fruit = signal("a"), day = signal("2026-03-10"), news = signal(false);
let kept: UIFieldEvent | undefined;
// One handler for every field, as in a form of the web: it knows which by the id.
const write = (event: UIFieldEvent): void => {
  const { id, value } = event.target;
  console.log(`${event.type} ${event.target.tagName} ${id} ${value} ${event.value === value} ${event.currentTarget.value === value}`);
  if (id === "name") name.set(value); else if (id === "story") story.set(value); else if (id === "fruit") fruit.set(value); else day.set(value);
  kept = event;
};
// A handler that only knows `event.value` still goes on a field.
const old = (event: UIPointerEvent): void => { console.log(`old ${event.type} ${event.value ?? "none"} ${event.target.id}`); };
// And one with a type of its own, as in code that came from a page of the web.
const own = (event: { target: { value: string } }): void => { console.log(`own ${event.target.value}`); };

describeScene("event.target of a field", scene => {
  scene.env({ platform: "macos", viewport: { width: 360, height: 420, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css("#page { width: 360px; height: 420px; font-size: 16px; } input, select, textarea { display: block; width: 200px; height: 30px; margin: 0; }");
  scene.root(() => (
    <div id="page">
      <input id="name" value={name.get()} onInput={write} onSubmit={(event) => { console.log(`submit ${event.target.value}`); }} />
      <textarea id="story" value={story.get()} onInput={write} />
      <select id="fruit" value={fruit.get()} onChange={write}><option value="a">apple</option><option id="mango" value="m">mango</option></select>
      <input id="day" type="date" value={day.get()} onChange={write} />
      <input id="news" type="checkbox" checked={news.get()} onChange={(event) => { news.set(event.target.checked); console.log(`news ${event.target.checked} ${event.target.value}`); }} />
      <input id="old" onInput={old} onChange={own} />
    </div>
  ));
  scene.action("the text fields", action => { action.click("#name"); action.type("né"); action.key(NTUI_INPUT_KEY_ENTER); action.click("#story"); action.type("a\nb"); });
  scene.action("the select", action => { action.click("#fruit"); action.click("#mango"); });
  scene.action("the date", action => { action.click("#day"); action.key(NTUI_INPUT_KEY_RIGHT); action.key(NTUI_INPUT_KEY_ENTER); });
  scene.action("the box", action => { action.click("#news"); });
  scene.action("the old way", action => { action.click("#old"); action.type("z"); action.click("#name"); });
  // An event kept for later says what it said, and its target is one.
  scene.action("the last one", () => { console.log(`kept ${kept?.target.value} ${kept?.target === kept?.currentTarget} ${name.get()} ${fruit.get()} ${news.get()}`); });
});

console.log("TS_NATIVE_UI_FIELD_EVENT_TARGET_DONE");
