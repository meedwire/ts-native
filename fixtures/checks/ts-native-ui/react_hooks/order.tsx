// What runs, and in which order, in the components of an app. `bun run test ts-native-ui-react` runs this file with the real React too, and what it
// prints has to be the same. A component that is given the same is in `memo` here: without it, React would run it again and this one does not.
import {
  createContext, Fragment, memo, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactNode,
} from "react";
import { openPage, print, type Page } from "./page.tsx";

let said: string[] = [];
function say(word: string): void { said.push(word); }
function step(name: string, page: Page | undefined): void {
  print(`${name}: ${said.join(" ")}${page === undefined ? "" : ` | ${page.texts()}`}`);
  said = [];
}
// Says when it runs, and when each effect of it starts and ends.
function useTold(name: string, value: number): void {
  say(`${name}(${value})`);
  useLayoutEffect(() => { say(`+L${name}${value}`); return () => { say(`-L${name}${value}`); }; }, [name, value]);
  useEffect(() => { say(`+E${name}${value}`); return () => { say(`-E${name}${value}`); }; }, [name, value]);
}

// Effects: who is inside first, all that ends before what starts, and what leaves.
const Leaf = memo(function Leaf(props: { name: string; value: number }) { useTold(props.name, props.value); return <p>{props.name}{props.value}</p>; });
function Branch(props: { name: string; value: number; children?: ReactNode }) { useTold(props.name, props.value); return <div>{props.children}</div>; }
function Effects() {
  const [value, setValue] = useState(0), [shown, setShown] = useState(true);
  useTold("top", value);
  useEffect(() => { say("always"); return () => { say("again"); }; });
  return (
    <div>
      <button id="more" onClick={() => setValue(value + 1)}>more</button>
      <button id="hide" onClick={() => setShown(!shown)}>hide</button>
      <Branch name="left" value={value}><Leaf name="a" value={value} /><Leaf name="b" value={0} /></Branch>
      {shown && <Branch name="right" value={0}><Leaf name="c" value={0} /><Branch name="deep" value={0}><Leaf name="d" value={0} /></Branch></Branch>}
      <Leaf name="z" value={0} />
    </div>
  );
}
function effects(): void {
  const page = openPage(() => <Effects />);
  step("effects mount", page);
  page.click("more");
  step("effects change", page);
  page.click("hide");
  step("effects leave", page);
  page.click("hide");
  step("effects return", page);
  page.close();
  step("effects close", undefined);
}

// State: what is set together, with a function, with the same, in the body and in the effects.
interface Setters { add: () => void; same: () => void; both: () => void; object: () => void }
let setters: Setters | undefined = undefined;
function States() {
  const [count, setCount] = useState(() => { say("first"); return 1; }), [name, setName] = useState("n"), [box, setBox] = useState({ a: 1 });
  const [seen, setSeen] = useState(count), runs = useRef(0);
  if (seen !== count) { say("adjust"); setSeen(count); }
  runs.current += 1;
  say(`run${runs.current}:${count}:${seen}:${name}:${box.a}`);
  setters = {
    add: () => { setCount((c) => c + 1); setCount((c) => c + 1); setCount((c) => { say("late"); return c * 10; }); },
    same: () => { setCount(count); setName(name); },
    both: () => { setCount(5); setName((n) => n + "!"); setCount((c) => c + 1); },
    object: () => { setBox((old) => old); setBox({ a: 2 }); setBox((old) => ({ a: old.a + 1 })); },
  };
  return <p>{count}-{name}-{box.a}</p>;
}
function Chained() {
  const [layout, setLayout] = useState(0), [late, setLate] = useState(0);
  say(`chain${layout}${late}`);
  useLayoutEffect(() => { say(`L${layout}`); if (layout < 2) setLayout(layout + 1); }, [layout]);
  useEffect(() => { say(`E${late}`); if (late < 2) setLate((n) => n + 1); }, [late]);
  return <p>{layout}{late}</p>;
}
// It sets a state in the body of its first run, before it is on the page.
function Settles() {
  const [step, setStep] = useState(() => { say("made"); return 0; }), kept = useRef(step), half = useMemo(() => { say(`half${step}`); return step / 2; }, [step]);
  say(`body${step}:${kept.current}:${half}`);
  if (step < 2) setStep(step + 1);
  useEffect(() => { say(`settled${step}`); }, [step]);
  return <p>{step}</p>;
}
function states(): void {
  const page = openPage(() => <States />);
  step("state mount", page);
  // After a change React runs the body once more before it sees that it is the same; this one does not.
  page.change(() => setters?.same());
  step("state same", page);
  page.change(() => setters?.add());
  step("state three times", page);
  page.change(() => setters?.both());
  step("state two", page);
  page.change(() => setters?.object());
  step("state object", page);
  page.close();
  step("state close", undefined);
  const chained = openPage(() => <Chained />);
  step("state in effects", chained);
  chained.close();
  const settles = openPage(() => <Settles />);
  step("state in the first run", settles);
  settles.close();
}

// Who goes on: the same function at the same place with the same key.
let made = 0;
const Item = memo(function Item(props: { name: string }) {
  const [id] = useState(() => { made += 1; return made; });
  useEffect(() => { say(`+${props.name}${id}`); return () => { say(`-${props.name}${id}`); }; }, [props.name, id]);
  return <p>{props.name}{id}</p>;
});
const Other = memo(function Other(props: { name: string }) { const [id] = useState(() => { made += 1; return made; }); return <p>other{props.name}{id}</p>; });
let show: ((next: ReactNode) => void) | undefined = undefined;
function Holder(props: { first: ReactNode }) {
  const [now, setNow] = useState<ReactNode>(props.first);
  show = (next: ReactNode) => setNow(() => next);
  return <div>{now}</div>;
}
const list = (names: string): ReactNode => names.split("").map((name) => <Item key={name} name={name} />);
function places(): void {
  const page = openPage(() => <Holder first={list("abcd")} />);
  const next = (name: string, what: ReactNode): void => { page.change(() => show?.(what)); step(name, page); };
  step("list", page);
  next("list back", list("dcba"));
  next("list middle", list("dxca"));
  next("list first out", list("xca"));
  next("list all others", list("mno"));
  next("list none", list(""));
  next("holes", <>{null}<Item name="h" />{false}</>);
  next("holes filled", <><Item name="i" /><Item name="h" />{false}</>);
  next("holes emptied", <>{null}<Item name="h" /></>);
  next("another function", <>{null}<Other name="h" /></>);
  next("another tag around", <div><Item name="t" /></div>);
  next("the tag stays", <div className="x"><Item name="t" /></div>);
  next("the tag goes", <section><Item name="t" /></section>);
  next("key", <Item key="1" name="k" />);
  next("same key", <Item key="1" name="l" />);
  next("other key", <Item key="2" name="l" />);
  next("two lists", <>{list("ab")}{list("ba")}</>);
  next("two lists change", <>{list("b")}{list("ab")}</>);
  next("fragments", <><Fragment key="p"><Item name="f" /></Fragment><Fragment key="q"><Item name="g" /></Fragment></>);
  next("fragments change", <><Fragment key="q"><Item name="g" /></Fragment><Fragment key="p"><Item name="f" /></Fragment></>);
  page.close();
  step("places close", undefined);
}

// Context goes through who does not run.
const Theme = createContext("none"), Size = createContext(0);
const Reads = memo(function Reads(props: { name: string }) { const theme = useContext(Theme); say(`${props.name}:${theme}`); return <p>{theme}</p>; });
const ReadsBoth = memo(function ReadsBoth() { const size = useContext(Size), theme = useContext(Theme), [n] = useState(7); say(`both:${theme}${size}${n}`); return <p>{theme}{size}</p>; });
const Wall = memo(function Wall() { say("wall"); return <div><Reads name="in" /><ReadsBoth /></div>; });
const Covered = memo(function Covered() { return <Theme.Provider value="inner"><Reads name="covered" /><Theme.Consumer>{(theme) => <p>{theme}</p>}</Theme.Consumer></Theme.Provider>; });
function Contexts() {
  const [theme, setTheme] = useState("dark"), [size, setSize] = useState(1);
  say("contexts");
  return (
    <div>
      <button id="theme" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>theme</button>
      <button id="size" onClick={() => setSize(size + 1)}>size</button>
      <Theme.Provider value={theme}><Size.Provider value={size}><Wall /></Size.Provider></Theme.Provider>
      <Reads name="out" />
    </div>
  );
}
function contexts(): void {
  const page = openPage(() => <Contexts />);
  step("context mount", page);
  page.click("theme");
  step("context theme", page);
  page.click("size");
  step("context size", page);
  page.close();
  const covered = openPage(() => <Theme.Provider value="outer"><Covered /><Reads name="after" /></Theme.Provider>);
  step("context covered", covered);
  covered.close();
}

// A store of outside, a reducer and what is kept from one run to the next.
interface Kept { count: number; other: number }
let kept: Kept = { count: 0, other: 0 };
let listeners: Array<() => void> = [];
function subscribe(changed: () => void): () => void {
  say("subscribe");
  listeners.push(changed);
  return () => { say("unsubscribe"); listeners = listeners.filter((one) => one !== changed); };
}
function put(next: Kept): void { kept = next; for (const one of listeners) one(); }
const Watcher = memo(function Watcher(props: { name: string }) {
  const count = useSyncExternalStore(subscribe, () => kept.count);
  say(`${props.name}=${count}`);
  useEffect(() => { say(`+${props.name}${count}`); }, [props.name, count]);
  return <p>{count}</p>;
});
// Changes the store before anybody listens to it.
const Early = memo(function Early() { useLayoutEffect(() => { put({ ...kept, count: 100 }); }, []); return <p>early</p>; });
type Action = { type: "add"; by: number } | { type: "none" };
function reduce(state: number, action: Action): number { say(`reduce-${action.type}`); return action.type === "add" ? state + action.by : state; }
function Rest() {
  const [total, send] = useReducer(reduce, 10, (start) => start * 2), [n, setN] = useState(0), id = useId(), firstId = useRef(id);
  const double = useMemo(() => { say(`memo${n}`); return n * 2; }, [n]), call = useCallback(() => n, [n]), before = useRef(call);
  say(`rest:${total}:${double}:${before.current === call}:${firstId.current === id}`);
  before.current = call;
  return (
    <div>
      <button id="send" onClick={() => { send({ type: "add", by: 1 }); send({ type: "add", by: 2 }); }}>send</button>
      <button id="next" onClick={() => setN(n + 1)}>next</button>
      <p>{total}-{double}</p>
    </div>
  );
}
function stores(): void {
  const page = openPage(() => <div><Watcher name="w" /><Watcher name="v" /></div>);
  step("store mount", page);
  page.change(() => put({ count: 1, other: 0 }));
  step("store change", page);
  page.change(() => put({ count: 1, other: 5 }));
  step("store the same", page);
  page.change(() => { put({ count: 2, other: 0 }); put({ count: 3, other: 0 }); });
  step("store twice", page);
  page.close();
  step("store close", undefined);
  const early = openPage(() => <div><Watcher name="w" /><Early /></div>);
  step("store changed before", early);
  early.close();
  step("store closed", undefined);
  const rest = openPage(() => <Rest />);
  step("rest mount", rest);
  rest.click("send");
  step("rest send", rest);
  rest.click("next");
  step("rest next", rest);
  rest.close();
}

effects();
states();
places();
contexts();
stores();
