// A store read by components: each one runs again only when what it chose changes. `log` has one entry for each time a component runs.
import { console } from "native:console";
import React from "react";
import { create, createStore, useStore } from "@meedwire/ts-native-ui-store";
import { createJSONStorage, persist, subscribeWithSelector, type StateStorage } from "@meedwire/ts-native-ui-store/middleware";
import { shallow, useShallow } from "@meedwire/ts-native-ui-store/shallow";
import { createWithEqualityFn, useStoreWithEqualityFn } from "@meedwire/ts-native-ui-store/traditional";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

const log: string[] = [];
function expectLog(what: string, expected: string): void {
  const got = log.join(" ");
  log.length = 0;
  if (got !== expected) throw new Error(`${what}: expected "${expected}", got "${got}"`);
}

interface Bears { bears: number; fish: number; names: string[]; feed: () => void; add: (by: number) => void }
const useBears = create<Bears>()((set, get) => ({
  bears: 1, fish: 10, names: ["ana", "bia"],
  feed: () => set((state) => ({ fish: state.fish - 1 })),
  add: (by) => set({ bears: get().bears + by }),
}));

function All() { const state = useBears(); log.push(`all:${state.bears}/${state.fish}`); return <div id="all" style={{ width: "10px", height: `${state.bears * 10}px` }} />; }
function Count() { const bears = useBears((state) => state.bears); log.push(`count:${bears}`); return <div id="count" style={{ width: "10px", height: `${bears * 10}px` }} />; }
function Fish() { const fish = useBears((state) => state.fish); log.push(`fish:${fish}`); return <div id="fish" style={{ width: "10px", height: `${fish}px` }} />; }
function Buttons() {
  const add = useBears((state) => state.add), feed = useBears((state) => state.feed);
  log.push("buttons");
  return <><div id="add" className="button" onClick={() => add(1)} /><div id="feed" className="button" onClick={feed} /></>;
}
// A new list at each call, with the same inside.
function Upper() { const names = useBears(useShallow((state) => state.names.map((name) => name.toUpperCase()))); log.push(`upper:${names.join("+")}`); return <div id="upper" style={{ width: "10px", height: `${names.length * 10}px` }} />; }

// A store that is not a hook, chosen by a property.
interface Place { x: number; y: number }
const place = createStore<Place>()(() => ({ x: 1, y: 2 }));
function At(props: { axis: "x" | "y" }) {
  const { axis } = props, value = useStore(place, (state) => axis === "x" ? state.x : state.y);
  log.push(`${axis}:${value}`);
  return <div id={axis} style={{ width: "10px", height: `${value}px` }} />;
}
function Swap() { const [axis, setAxis] = React.useState<"x" | "y">("x"); return <div id="swap" className="button" onClick={() => setAxis("y")}><At axis={axis} /></div>; }

// Who says what is the same.
const useNear = createWithEqualityFn<Place>()(() => ({ x: 0, y: 0 }), shallow);
function Near() { const x = useNear((state) => state.x, (a, b) => Math.abs(a - b) < 5); log.push(`near:${x}`); return <div id="near" style={{ width: "10px", height: "10px" }} />; }
function Pair() { const pair = useNear((state) => ({ y: state.y })); log.push(`pair:${pair.y}`); return <div id="pair" style={{ width: "10px", height: "10px" }} />; }
function Far() { const x = useStoreWithEqualityFn(place, (state) => state.x, (a, b) => Math.abs(a - b) < 50); log.push(`far:${x}`); return <div id="far" style={{ width: "10px", height: "10px" }} />; }

// Middleware under the hook.
let saved: string | null = "{\"state\":{\"theme\":\"dark\"},\"version\":0}";
const storage: StateStorage = { getItem: () => saved, setItem: (_name, value) => { saved = value; }, removeItem: () => { saved = null; } };
interface Settings { theme: string; size: number }
const useSettings = create<Settings>()(persist(() => ({ theme: "light", size: 1 }), { name: "settings", storage: createJSONStorage(() => storage) }));
const useWatched = create<Place>()(subscribeWithSelector(() => ({ x: 0, y: 0 })));
function Theme() { const theme = useSettings((state) => state.theme); log.push(`theme:${theme}`); return <div id="theme" style={{ width: "10px", height: "10px" }} />; }

describeScene("StoreHooks", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 400, density: 1 }, backend: "software-reference", inset: 0, renderMode: "incremental" });
  scene.css(".button { width: 100px; height: 20px; }");
  scene.root(() => <><Count /><Fish /><Upper /><Buttons /><Swap /><Near /><Pair /><Far /><Theme /><All /></>);
  scene.action("mount", action => {
    expectLog("mount", "count:1 fish:10 upper:ANA+BIA buttons x:1 near:0 pair:0 far:1 theme:dark all:1/10");
    action.click("#add");
    action.expectLayout("#count").toMatchBox({ x: 0, y: 0, width: 10, height: 20 });
  });
  scene.action("only who chose it", action => { expectLog("add", "count:2 all:2/10"); action.click("#feed"); });
  scene.action("the same list inside", action => {
    expectLog("feed", "fish:9 all:2/9");
    useBears.setState({ names: ["ana", "bia"] });
    action.advanceTime(16);
  });
  scene.action("another list", action => {
    expectLog("same names", "all:2/9");
    useBears.setState((state) => ({ names: [...state.names, "caio"] }));
    action.advanceTime(16);
    action.expectLayout("#upper").toMatchBox({ x: 0, y: 29, width: 10, height: 30 });
  });
  scene.action("two changes, one run", action => {
    expectLog("names", "upper:ANA+BIA+CAIO all:2/9");
    useBears.getState().add(1);
    useBears.getState().add(1);
    action.advanceTime(16);
  });
  scene.action("another selector", action => { expectLog("twice", "count:4 all:4/9"); action.click("#swap"); });
  scene.action("the place it left", action => { expectLog("swap", "y:2"); place.setState({ x: 5 }); action.advanceTime(16); });
  scene.action("the place it chose", action => { expectLog("x", ""); place.setState({ y: 7 }); action.advanceTime(16); });
  scene.action("near enough", action => { expectLog("y", "y:7"); useNear.setState({ x: 3 }); action.advanceTime(16); });
  scene.action("not near", action => { expectLog("near", ""); useNear.setState({ x: 6 }); action.advanceTime(16); });
  scene.action("equality of the store", action => { expectLog("far", "near:6"); useNear.setState({ y: 1 }); action.advanceTime(16); });
  scene.action("equality of the hook", action => { expectLog("pair", "pair:1"); place.setState({ x: 99 }); action.advanceTime(16); });
  scene.action("middleware", action => {
    expectLog("far", "far:99");
    const seen: number[] = [], stop = useWatched.subscribe((state) => state.x, (x, before) => { seen.push(before, x); });
    useWatched.setState({ y: 5 });
    useWatched.setState({ x: 2 });
    stop();
    useWatched.setState({ x: 3 });
    if (seen.join() !== "0,2") throw new Error(seen.join());
    if (!useSettings.persist.hasHydrated()) throw new Error("not read");
    useSettings.setState({ theme: "blue" });
    if (saved !== "{\"state\":{\"theme\":\"blue\",\"size\":1},\"version\":0}") throw new Error(saved ?? "nothing");
    action.advanceTime(16);
  });
  scene.action("end", () => { expectLog("theme", "theme:blue"); });
});
console.log("STORE_HOOKS_DONE");
