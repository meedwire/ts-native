// A component written as in React: `react` here is the alias of ts-native-ui-react in package.json.
import { console } from "native:console";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { signal } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

const log: string[] = [];
const shown = signal(true);
function told(): string { const all = log.join(" "); log.length = 0; return all; }
function expectLog(what: string, expected: string): void {
  const got = told();
  if (got !== expected) throw new Error(`${what}: expected "${expected}", got "${got}"`);
}

function Child(props: { name: string; size: number }) {
  const [extra, setExtra] = useState(0);
  const runs = useRef(0);
  runs.current += 1;
  log.push(`${props.name}:run${runs.current}`);
  useLayoutEffect(() => { log.push(`${props.name}:layout`); return () => { log.push(`${props.name}:layout-end`); }; }, [props.size]);
  useEffect(() => { log.push(`${props.name}:effect`); return () => { log.push(`${props.name}:effect-end`); }; }, [props.size]);
  return <div id={props.name} style={{ width: "50px", height: `${props.size + extra}px` }} onClick={() => { setExtra((n) => n + 1); setExtra((n) => n + 1); }} />;
}
function Parent() {
  const [size, setSize] = useState(10);
  log.push("parent:run");
  useEffect(() => { log.push("parent:effect"); return () => { log.push("parent:effect-end"); }; }, []);
  return (
    <div id="parent">
      <div id="grow" className="button" onClick={() => setSize(size + 10)} />
      <div id="same" className="button" onClick={() => setSize(size)} />
      {size > 10 && <Child name="extra" size={5} />}
      <Child name="child" size={size} />
    </div>
  );
}

describeScene("ReactHooks", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 200, density: 1 }, backend: "software-reference", inset: 0, renderMode: "incremental" });
  scene.css(".button { width: 100px; height: 20px; }");
  scene.root(() => <div>{shown.get() ? <Parent /> : ""}</div>);
  scene.expectLayout("#child").toMatchBox({ x: 0, y: 40, width: 50, height: 10 });
  scene.action("state of the child, updates together", action => {
    expectLog("mount", "parent:run child:run1 child:layout child:effect parent:effect");
    action.click("#child");
    action.expectLayout("#child").toMatchBox({ x: 0, y: 40, width: 50, height: 12 });
  });
  scene.action("same value", action => {
    expectLog("click", "child:run2");
    action.click("#same");
  });
  scene.action("the parent runs, the child goes on after a new brother", action => {
    expectLog("same", "");
    action.click("#grow");
    action.expectLayout("#child").toMatchBox({ x: 0, y: 45, width: 50, height: 22 });
  });
  scene.action("leaves", action => {
    expectLog("grow", "parent:run extra:run1 child:run3 child:layout-end extra:layout child:layout child:effect-end extra:effect child:effect");
    shown.set(false);
    action.advanceTime(16);
  });
  scene.action("left", () => {
    expectLog("leave", "extra:layout-end child:layout-end parent:effect-end extra:effect-end child:effect-end");
  });
});
console.log("REACT_HOOKS_DONE");
