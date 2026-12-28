import { console } from "native:console";
import { signal, type UIPointerInputEvent } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// Pointer Events and `touch-action`: a map that follows a finger and the mouse, over a page that scrolls, the same compiled and in Bun.
const at = signal(0);
let said: string[] = [];
let from = 0;
const note = (e: UIPointerInputEvent): void => {
  said.push(e.type.slice(7) + ":" + e.currentTarget.id + ":" + e.pointerType + e.pointerId + (e.isPrimary ? "*" : "") + ":" + e.button + "/" + e.buttons + ":" + e.clientX + "," + e.clientY);
};
const start = (e: UIPointerInputEvent): void => { from = e.clientX - at.get(); e.setPointerCapture(e.pointerId); note(e); };
const follow = (e: UIPointerInputEvent): void => { if (e.buttons === 1) at.set(e.clientX - from); note(e); };
const inner = (e: UIPointerInputEvent): void => { note(e); e.preventDefault(); e.stopPropagation(); };
const say = (step: string): void => { console.log(step + " at=" + at.get() + " " + said.join(" ")); said = []; };
const map = (id: string): ReturnType<typeof jsx> => jsx("div", { id, className: "map", onPointerDown: start, onPointerMove: follow, onPointerUp: note, onPointerCancel: note });

describeScene("ScenePointerEvents", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 300, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0.5 });
  scene.css(".map { height: 100px; } #still { touch-action: none; } #across { touch-action: pan-y; } #stop { height: 40px; } #tall { height: 600px; }");
  scene.root(() => jsx("div", { id: "page", onPointerDown: note, onPointerUp: note, children: [
    map("still"), map("across"),
    jsx("div", { id: "stop", onPointerDown: inner }),
    jsx("div", { id: "tall" }),
  ] }));

  scene.action("a finger drags the map that keeps it", action => {
    action.finger("down", { x: 50, y: 50 });
    action.finger("move", { x: 80, y: 50 });
    action.finger("move", { x: 80, y: 250 });
    action.finger("up", { x: 80, y: 250 });
    say("finger");
  });
  scene.action("the mouse too, out of the element with the capture", action => {
    action.press({ x: 50, y: 50 });
    action.hover({ x: 20, y: 280 });
    action.release();
    action.hover({ x: 20, y: 120 });
    say("mouse");
  });
  scene.action("pan-y gives the horizontal drag to the app", action => {
    action.finger("down", { x: 50, y: 150 });
    action.finger("move", { x: 90, y: 150 });
    action.finger("up", { x: 90, y: 150 });
    say("across");
  });
  scene.action("two fingers, and one that stops the event", action => {
    action.finger("down", { x: 50, y: 220 }, 0);
    action.finger("down", { x: 60, y: 10 }, 1);
    action.finger("up", { x: 50, y: 220 }, 0);
    action.finger("cancel", { x: 60, y: 10 }, 1);
    say("two");
  });
  scene.action("and the vertical one to the page", action => {
    action.finger("down", { x: 50, y: 150 });
    action.finger("move", { x: 50, y: 120 });
    action.finger("move", { x: 50, y: 60 });
    action.finger("up", { x: 50, y: 60 });
    say("scroll");
  });
});
