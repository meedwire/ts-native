// The app of `examples/react`, used by a person: it loads, searches, opens a row, adds a task, and a change the server refuses goes back.
import { console } from "native:console";
import { readFileSync } from "native:fs";
import { setTimeout } from "native:timers";
import { parse } from "@meedwire/ts-native-ui-css";
import { ScenePage } from "@meedwire/ts-native-ui-test/scene-api";
import App from "../../../../examples/react/ui.tsx";
import { server } from "../../../../examples/react/data/server.ts";

const ENTER = 7, BACKSPACE = 1;
const css = readFileSync("packages/ts-native-ui-react-native/src/style.css", "utf8") + readFileSync("examples/react/app.css", "utf8");
server.delay = 20;
const page = new ScenePage(<App />, parse(css), 390, 700, 1, {});

function tap(selector: string): void {
  const place = page.places(selector)[0];
  if (place === undefined) throw new Error(`no ${selector}`);
  const box = page.boxOf(place);
  page.tap(box.x + box.width / 2, box.y + box.height / 2);
}
function show(step: string): void { console.log(step + ": " + page.lines().map((line) => line.text).filter((text) => text !== "").join(" | ")); }
async function served(): Promise<void> {
  await new Promise<void>((resolve) => { setTimeout(() => resolve(), 60); });
  page.frames();
}

async function main(): Promise<void> {
  show("opened");
  await served();
  show("loaded");
  tap("#open-2");
  show("row opened");
  tap("#search");
  page.type("close");
  show("searched");
  page.type("x");
  show("nothing found");
  for (let i = 0; i < 6; i++) page.key(BACKSPACE, 0);
  show("search erased");
  tap("#new-task");
  page.type("ab");
  tap("#add");
  show("too short");
  tap("#new-task");
  page.type("solute");
  page.key(ENTER, 0);
  show("added, not saved yet");
  await served();
  show("saved");
  server.refuses = true;
  tap("#check-3");
  show("checked at once");
  await served();
  show("refused: as it was");
  tap("#theme");
  show("light");
  console.log("light pages: " + String(page.places(".light").length));
  page.close();
}
void main();
