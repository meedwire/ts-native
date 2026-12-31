/**
 * Draws each piece of `css.ts` on the engine and in Chrome, with it and without it, and says whether the two are the same.
 * Runs with `--preload scripts/dev/bun-engine-preload.ts`.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Picture } from "../lib/chrome.ts";
import { openTab, writePng } from "../lib/chrome.ts";
import { ExamplePage } from "../lib/example-page.ts";
import type { Drawing } from "./css.ts";

export interface Seen { state: "yes" | "ignored" | "different" | "nothing"; why: string }
const WIDTH = 144, HEIGHT = 96, EDGE = 12, ACROSS = 6, NEAR = 0.25, TILE = 8, APART = 40, FINE = 24;
const SCENES = {
  boxes: '<div className="b" /><div className="b c" /><div className="b" />', text: "Some  plain words to read", one: "", line: "\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0",
};
const BASE = `body { background: #fff; } .cell { position: absolute; width: ${WIDTH - 2 * EDGE}px; height: ${HEIGHT - 2 * EDGE}px; padding: ${EDGE}px; overflow: hidden; font-size: 14px; }
.box { width: 100px; background: #dde; } .b { width: 24px; height: 12px; background: #46a; } .c { height: 18px; background: #a64; } .words { width: 110px; } .line { width: 110px; font-size: 40px; } .solid { width: 44px; height: 26px; background: #46a; }`;

/** `$` is the element where the piece has a `&` of its own. */
function ruleOf(css: string, target: string): string { return (css.includes("{") ? css : `& { ${css} }`).replaceAll(css.includes("$") ? "$" : "&", target); }

async function draw(drawings: readonly Drawing[], withThem: boolean, folder: string, address: string): Promise<{ engine: Picture; chrome: Picture; mine: { name: string; x: number; y: number; width: number; height: number }[]; theirs: number[][] }> {
  const rows = Math.ceil(drawings.length / ACROSS), width = WIDTH * ACROSS, height = HEIGHT * rows;
  const target = (one: Drawing, i: number): string => one.html !== undefined ? withThem ? one.html : "" : `<div id="t${i}" className="${{ boxes: "box", text: "words", one: "solid", line: "line" }[one.scene ?? "boxes"]} t${i}">${SCENES[one.scene ?? "boxes"]}</div>`;
  const cells = drawings.map((one, i) => `<div className="cell" style={{ left: ${(i % ACROSS) * WIDTH}, top: ${Math.floor(i / ACROSS) * HEIGHT} }}>${target(one, i)}</div>`);
  const name = withThem ? "with" : "without", entry = join(folder, `${name}.tsx`);
  writeFileSync(join(folder, `${name}.css`), `${BASE}\n${withThem ? drawings.map((one, i) => one.html === undefined ? ruleOf(one.css, `.t${i}`) : "").join("\n") : ""}`);
  writeFileSync(entry, `import type { UINode } from "@meedwire/ts-native-ui";\nimport "./${name}.css";\nexport default function App(): UINode { return <div>${cells.join("\n")}</div>; }\n`);
  const page = await ExamplePage.open(entry, width, height, undefined, 1, false), mine = page.boxes(), engine = page.drawn(), file = join(folder, `${name}.html`);
  writeFileSync(file, page.chromeDocument());
  const tab = await openTab(address);
  await tab.show(file, width, height);
  const theirs = await tab.value<number[][]>(`page(${JSON.stringify(page.picture())})`), chrome = await tab.picture();
  await tab.close();
  return { engine: { ...engine, data: engine.data.slice() }, chrome, mine, theirs };
}

/** How many tiles of the cell AT are not of the same color in the two; with two more pictures, how many did not change alike from them. */
function apart(a: Picture, b: Picture, at: number, levels: number, fromA?: Picture, fromB?: Picture): number {
  const left = (at % ACROSS) * WIDTH, top = Math.floor(at / ACROSS) * HEIGHT;
  let count = 0;
  for (let y = top; y < top + HEIGHT; y += TILE) for (let x = left; x < left + WIDTH; x += TILE) {
    const sum = [0, 0, 0];
    for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) for (let k = 0; k < 3; k++) sum[k]! += a.data[((y + j) * a.width + x + i) * 4 + k]! - b.data[((y + j) * b.width + x + i) * 4 + k]!
      - (fromA === undefined || fromB === undefined ? 0 : fromA.data[((y + j) * a.width + x + i) * 4 + k]! - fromB.data[((y + j) * b.width + x + i) * 4 + k]!);
    if (sum.some((v) => Math.abs(v) / (TILE * TILE) > levels)) count += 1;
  }
  return count;
}

export async function seeAll(drawings: readonly Drawing[], folder: string, address: string): Promise<Seen[]> {
  writeFileSync(join(folder, "green.png"), writePng({ width: 4, height: 2, data: Uint8Array.from({ length: 32 }, (_, i) => [10, 160, 90, 255][i % 4]!) }));
  const plain = await draw(drawings, false, folder, address), said = await draw(drawings, true, folder, address);
  // The cells come one after the other, each before what is in it.
  let cell = -1;
  const cellOf = said.mine.map((box) => { if (box.name === "div.cell") cell += 1; return cell; });
  if (process.env["PICTURES"] !== undefined) { writeFileSync(join(folder, "engine.png"), writePng(said.engine)); writeFileSync(join(folder, "chrome.png"), writePng(said.chrome)); }
  return drawings.map((_, at): Seen => {
    const mineAt = (i: number): boolean => cellOf[i] === at, moved = drawings[at]!.html !== undefined || said.theirs.some((box, i) => mineAt(i) && box.some((v, k) => Math.abs(v - plain.theirs[i]![k]!) > NEAR));
    if (!moved && apart(said.chrome, plain.chrome, at, 3) === 0) return { state: "nothing", why: "Chrome shows the same without it" };
    const wrong = said.mine.flatMap((box, i) => {
      const want = said.theirs[i]!, got = [box.x, box.y, box.width, box.height];
      return mineAt(i) && got.some((v, k) => Math.abs(v - want[k]!) > NEAR) ? [`${box.name} ${got.map(Math.round).join(",")} for ${want.map(Math.round).join(",")}`] : [];
    });
    // The letters are not as heavy in the two, so where the words stay what counts is the change.
    const words = drawings[at]!.scene === "text" || drawings[at]!.html !== undefined;
    const tiles = !words ? apart(said.engine, said.chrome, at, FINE) : apart(said.engine, said.chrome, at, APART) + (moved ? 0 : apart(said.engine, said.chrome, at, FINE, plain.engine, plain.chrome)), same = apart(said.engine, plain.engine, at, 3) === 0;
    if (wrong.length === 0 && tiles === 0 && (moved || !same)) return { state: "yes", why: "" };
    return { state: same ? "ignored" : "different", why: `${tiles} tiles; ${wrong.slice(0, 2).join("; ")}` };
  });
}
