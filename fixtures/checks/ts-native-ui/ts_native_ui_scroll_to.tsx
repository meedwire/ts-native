import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { scrollTo, signal } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// The app scrolls a box: `scrollTo(id, where)`, at once or smoothly, and the box hears it. Ten columns of 100 px in 300, and a button that goes on by one.
const at = signal(0);
let to = 0;
function next(): void {
  to += 100;
  scrollTo("#board", { left: to, behavior: "smooth" });
}
function expectAt(expected: number): void {
  if (Math.abs(at.get() - expected) > 0.01) throw new Error("expected " + String(expected) + ", at " + String(at.get()));
}
function Page() {
  return (
    <div id="page">
      <div id="board" onScroll={(event) => at.set(event.scrollX)}>{[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => <div className="col">{i}</div>)}</div>
      <button id="next" onClick={next}>next</button>
      <p id="at">{at}</p>
    </div>
  );
}

describeScene("ScrollTo", (scene) => {
  scene.env({ platform: "macos", viewport: { width: 300, height: 400 }, backend: "software-reference", inset: 0 });
  scene.css("#board { display: flex; overflow-x: auto; height: 100px; } .col { flex: none; width: 100px; } #next { display: block; width: 80px; height: 40px; }");
  scene.root(() => <Page />);

  scene.action("at once, and no further than the contents", (action) => {
    scrollTo("#board", { left: 250 });
    action.advanceTime(50);
    expectAt(250);
    scrollTo("#board", { left: 5000 });
    scrollTo("#nothing", { left: 10 });
    action.advanceTime(50);
    expectAt(700);
    scrollTo("#board", { left: 0 });
    action.advanceTime(50);
    expectAt(0);
  });
  scene.action("a button goes on by one, smoothly", (action) => {
    action.click("#next");
    action.advanceTime(600);
    expectAt(100);
    action.click("#next");
    action.advanceTime(600);
    expectAt(200);
  });
});
console.log("SCROLL_TO_DONE");
