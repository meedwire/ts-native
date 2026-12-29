// Context, memo, a store of outside, reducer, ids, the default import and an error that a boundary holds.
import { console } from "native:console";
import { Set } from "native:set";
import React, { createContext, createElement, ErrorBoundary, isValidElement, memo, useContext, useEffect, useId, useMemo, useReducer, useState, useSyncExternalStore, type PropsWithChildren } from "react";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

const log: string[] = [];
function expectLog(what: string, expected: string): void {
  const got = log.join(" ");
  log.length = 0;
  if (got !== expected) throw new Error(`${what}: expected "${expected}", got "${got}"`);
}
interface Theme { size: number }
const ThemeContext = createContext<Theme>({ size: 1 });

let count = 0;
const listeners = new Set<() => void>();
const store = {
  subscribe: (changed: () => void) => { listeners.add(changed); return () => { listeners.delete(changed); }; },
  read: () => count,
  set: (next: number) => { count = next; for (const one of listeners) one(); },
};

const Reader: React.FC<{ name: string }> = ({ name }) => {
  const { size } = useContext(ThemeContext);
  log.push(`${name}:${size}`);
  return <div id={name} style={{ width: "10px", height: `${size}px` }} />;
};
// Its children are of who holds it: they do not run because this does.
function ThemeProvider({ children }: PropsWithChildren<{}>) {
  const [size, setSize] = useState(10), theme = useMemo(() => ({ size }), [size]);
  return <ThemeContext.Provider value={theme}><div id="bigger" className="button" onClick={() => setSize(size + 5)} />{children}</ThemeContext.Provider>;
}
const Counter = memo(function Counter() {
  const now = useSyncExternalStore(store.subscribe, store.read), id = useId();
  log.push(`counter:${now}:${id !== "" && id === id.trim()}`);
  const shown = createElement("div", { id: "counter", style: { width: "10px", height: `${now + 1}px` } });
  if (!isValidElement(shown) || isValidElement("text")) throw new Error("isValidElement");
  return now > 90 ? null : shown;
});
const Near = memo((props: { value: number }) => { log.push(`near:${props.value}`); return <div id="near" style={{ width: "10px", height: `${props.value}px` }} />; },
  (before, next) => Math.abs(before.value - next.value) < 3);
type Step = { type: "add"; by: number } | { type: "reset" };
function reduce(state: number, step: Step): number { return step.type === "add" ? state + step.by : 0; }
function Steps() {
  const [total, send] = useReducer(reduce, 1);
  return <div id="steps" style={{ width: "10px", height: "10px" }} onClick={() => send({ type: "add", by: 2 })}><Near value={total} /></div>;
}
function Fails(props: { when: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { if (broken && props.when === "effect") throw new Error("in the effect"); }, [broken, props.when]);
  if (broken && props.when === "body") throw new Error("in the body");
  return <div id={props.when} className="button" onClick={() => setBroken(true)} />;
}
function Held(props: { when: string }) {
  return (
    <ErrorBoundary onError={(error) => { log.push(`held:${error instanceof Error ? error.message : "?"}`); }}
      fallbackRender={({ resetErrorBoundary }) => <div id={`${props.when}-again`} className="button" onClick={resetErrorBoundary} />}>
      <Fails when={props.when} />
    </ErrorBoundary>
  );
}

describeScene("ReactMore", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 400, density: 1 }, backend: "software-reference", inset: 0, renderMode: "incremental" });
  scene.css(".button { width: 100px; height: 20px; }");
  scene.root(() => <><ThemeProvider><Reader name="inside" /></ThemeProvider><Reader name="outside" />{createElement(Counter, {})}<Steps /><Held when="body" /><Held when="effect" /></>);
  scene.expectLayout("#inside").toMatchBox({ x: 0, y: 20, width: 10, height: 10 });
  scene.expectLayout("#outside").toMatchBox({ x: 0, y: 30, width: 10, height: 1 });
  scene.action("context", action => {
    expectLog("mount", "inside:10 outside:1 counter:0:true near:1");
    action.click("#bigger");
    action.expectLayout("#inside").toMatchBox({ x: 0, y: 20, width: 10, height: 15 });
  });
  scene.action("store", action => {
    expectLog("context", "inside:15");
    store.set(4);
    action.advanceTime(16);
    action.expectLayout("#counter").toMatchBox({ x: 0, y: 36, width: 10, height: 5 });
  });
  scene.action("memo says it is the same", action => { expectLog("store", "counter:4:true"); action.click("#steps"); });
  scene.action("and then not", action => { expectLog("near", ""); action.click("#steps"); });
  scene.action("nothing", action => { expectLog("far", "near:5"); store.set(100); action.advanceTime(16); });
  scene.action("error in the body", action => { expectLog("gone", "counter:100:true"); action.click("#body"); action.click("#body-again"); action.click("#body"); });
  scene.action("error in an effect", action => { expectLog("body", "held:in the body held:in the body"); action.click("#effect"); action.click("#effect-again"); });
  scene.action("end", () => { expectLog("effect", "held:in the effect"); });
});
console.log("REACT_MORE_DONE");
