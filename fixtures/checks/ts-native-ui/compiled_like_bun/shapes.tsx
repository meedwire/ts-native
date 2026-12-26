import "native:string";
import { console } from "native:console";
import { Map } from "native:map";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";
import { Drinks } from "./drinks.tsx";
import { Foods } from "./foods.tsx";

// The shapes of a value that were right in Bun and wrong compiled, on a page: each one came from a defect a person saw.
const ENV = { platform: "android", viewport: { width: 300, height: 400, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0.5 } as const;
const CSS = "#page { width: 300px; } .row { height: 20px; font-size: 14px; line-height: 20px; }";

// 1. What a class computes, read through a type: a getter has no place in the object.
interface Gauge { get level(): number; readonly name: string }
class Tank { readonly name = "tank"; poured = 0; get level(): number { return this.poured * 10; } }
class Deep extends Tank { override get level(): number { return super.level + 1; } }
const tank = new Tank(), deep = new Deep(), poured = signal(0);
function pour(): void { tank.poured += 1; deep.poured += 2; poured.set(tank.poured); }
function Level({ gauge, id }: { gauge: Gauge; id: string }): UINode {
  const { level } = gauge;
  return <div id={id} className="row">{`${gauge.name} ${gauge.level} ${level}`}</div>;
}
function Levels(): UINode {
  const last: Gauge | undefined = poured.get() > 0 ? deep : undefined;
  return <div id="page"><Level gauge={tank} id="tank" /><Level gauge={deep} id="deep" /><div id="last" className="row">{last?.level ?? "none"}</div><div id="pour" className="row" onClick={pour}>pour</div></div>;
}

// 2. An object with more than its type asks for, and in another order: read by name, through `?.` and by a key.
interface Dish { label: string; price: number }
const soup = { code: 77, hot: true, label: "soup", notes: ["salt"], price: 12 }, cake = { label: "cake", price: 9 };
const menu: Dish[] = [soup, cake], dish = signal<Dish>(cake);
const spare = { cold: true, ...soup }, extras: (Dish | undefined)[] = [spare, cake, undefined];
function spell(one: Dish | undefined, key: "label" | "price"): string { return `${one?.label ?? "-"} ${one?.price ?? "-"} ${one === undefined ? "-" : one[key]}`; }
function Price({ of }: { of: Dish }): UINode { return <div id={`price-${of.label}`} className="row" onClick={() => dish.set(of)}>{`${of.label} ${of.price}`}</div>; }
function Menu(): UINode {
  return <div id="page">{menu.map((one) => <Price key={one.label} of={one} />)}<div id="dish" className="row">{`${dish.get().label} ${dish.get().price}`}</div>
    {extras.map((one, i) => <div key={i} id={`extra-${i}`} className="row">{`${spell(one, "label")} ${spell(one, "price")}`}</div>)}</div>;
}

// 3. A variable of the module that has another value elsewhere in the text.
let chosen: string | undefined;
let times: number | undefined;
let mood: string | undefined;
const turn = signal(0);
function choose(name: string | undefined): void { chosen = name; times = name === undefined ? undefined : (times ?? 0) + 1; turn.update((before) => before + 1); }
function cheer(): void { mood = "glad"; turn.update((before) => before + 1); }
function Choice(): UINode {
  const turns = turn.get();
  let said = "nobody";
  if (chosen !== undefined) said = chosen;
  let before: string | undefined, walk = "";
  for (const step of ["a", "b"]) { walk += `${before ?? "start"}>`; before = `at ${step}`; }
  return (
    <div id="page">
      <div id="chosen" className="row">{`${chosen ?? "none"} ${times ?? 0} ${said} ${turns}`}</div>
      <div id="mood" className="row" onClick={cheer}>{`${mood ?? "calm"} ${walk}`}</div>
      <div id="ana" className="row" onClick={() => choose("ana")}>ana</div>
      <div id="clear" className="row" onClick={() => choose(undefined)}>clear</div>
    </div>
  );
}

// 4. The same names in two modules: `drinks.tsx` and `foods.tsx`.
function Both(): UINode { return <div id="page"><Drinks /><Foods /></div>; }

// 5. A list that is walked in each of the ways there are.
const bytes = new Uint8Array([3, 1, 2]), stock = new Map<string, number>([["a", 1], ["b", 2]]);
function walked(list: Uint8Array | number[]): string {
  const [first, ...rest] = list, seen: number[] = [];
  for (const one of list) seen.push(one * 2);
  return `${first} ${rest.join("+")} ${seen.join(",")} ${[0, ...list].length} ${Array.from(list).join("")}`;
}
function Lists(): UINode {
  const rows: UINode[] = [];
  stock.forEach((count, name) => { rows.push(<div key={name} id={`stock-${name}`} className="row">{`${name}=${count}`}</div>); });
  for (const [i, letter] of [..."né"].entries()) rows.push(<div key={i} id={`letter-${i}`} className="row">{letter}</div>);
  return <div id="page"><div id="bytes" className="row">{walked(bytes)}</div><div id="plain" className="row">{walked([3, 1, 2])}</div>{rows}</div>;
}

const line = (text: string): { text: string; height: number }[] => [{ text, height: 20 }];
describeScene("CompiledGetter", scene => {
  scene.env(ENV); scene.css(CSS); scene.root(() => <Levels />);
  scene.expectText("#last").toHaveLines(line("none"));
  scene.action("pour", action => {
    action.click("#pour");
    action.expectText("#tank").toHaveLines(line("tank 10 10"));
    action.expectText("#deep").toHaveLines(line("tank 21 21"));
    action.expectText("#last").toHaveLines(line("21"));
  });
});
describeScene("CompiledWider", scene => {
  scene.env(ENV); scene.css(CSS); scene.root(() => <Menu />);
  scene.expectText("#price-soup").toHaveLines(line("soup 12"));
  scene.expectText("#extra-0").toHaveLines(line("soup 12 soup soup 12 12"));
  scene.expectText("#extra-1").toHaveLines(line("cake 9 cake cake 9 9"));
  scene.expectText("#extra-2").toHaveLines(line("- - - - - -"));
  scene.action("another dish", action => { action.click("#price-soup"); action.expectText("#dish").toHaveLines(line("soup 12")); });
});
describeScene("CompiledReassigned", scene => {
  scene.env(ENV); scene.css(CSS); scene.root(() => <Choice />);
  scene.expectText("#chosen").toHaveLines(line("none 0 nobody 0"));
  scene.expectText("#mood").toHaveLines(line("calm start>at a>"));
  scene.action("cheer", action => { action.click("#mood"); action.expectText("#mood").toHaveLines(line("glad start>at a>")); });
  scene.action("choose", action => { action.click("#ana"); action.click("#ana"); action.expectText("#chosen").toHaveLines(line("ana 2 ana 3")); });
  scene.action("clear", action => { action.click("#clear"); action.expectText("#chosen").toHaveLines(line("none 0 nobody 4")); });
});
describeScene("CompiledHomonyms", scene => {
  scene.env(ENV); scene.css(CSS); scene.root(() => <Both />);
  scene.expectText("#water").toHaveLines(line("drink:water"));
  scene.expectText("#rice").toHaveLines(line("rice (food)"));
  scene.expectText("#drinks-line").toHaveLines(line("drink 2"));
  scene.expectText("#foods-line").toHaveLines(line("food 1050"));
  scene.action("one of each", action => {
    action.click("#juice"); action.click("#soup");
    action.expectText("#drinks").toHaveLines(line("2"));
    action.expectText("#foods").toHaveLines(line("57"));
  });
});
describeScene("CompiledLists", scene => {
  scene.env(ENV); scene.css(CSS); scene.root(() => <Lists />);
  scene.expectText("#bytes").toHaveLines(line("3 1+2 6,2,4 4 312"));
  scene.expectText("#plain").toHaveLines(line("3 1+2 6,2,4 4 312"));
  scene.expectText("#stock-b").toHaveLines(line("b=2"));
  scene.expectText("#letter-1").toHaveLines(line("é"));
});
// What is said here is compared line by line with Bun, besides what the scenes ask for.
console.log("shapes", tank.level, deep.level, chosen, times, walked(bytes), [...menu].map((one) => Object.keys(one).length).join(","));
console.log("COMPILED_SHAPES_DONE");
