import { console } from "native:console";
import { mem } from "native:mem";
import { signal } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { setAtlas } from "@meedwire/ts-native-ui-engine/box-tree/ink";
import { CANVAS_WIDTH, PEN_X, PEN_Y, SYSTEM_SIZE, setSystemLetters } from "@meedwire/ts-native-ui-engine/box-tree/system-letters";
import { FONT_ATLAS_SANS_SERIF } from "@meedwire/ts-native-ui-engine/text/generated/font-atlas-sans-serif";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// A letter that no font of the app has comes from the system, here one whose letters are squares of half the font size over the baseline, a
// font size wide. What is measured is what is drawn, and it is asked once for each letter: never for what the fonts have.

setAtlas(0, FONT_ATLAS_SANS_SERIF);
let measured = 0, drawn = 0;
setSystemLetters({
  measure(): number { measured += 1; return 1; },
  draw(_bytes: number, _count: number, _bold: boolean, canvas: number): number {
    drawn += 1;
    for (let y = 0; y < SYSTEM_SIZE / 2; y++) mem.fill(canvas + (PEN_Y - 1 - y) * CANVAS_WIDTH + PEN_X, 255, SYSTEM_SIZE / 2);
    return 1;
  },
});
function asked(what: string, measures: number, draws: number): void {
  if (measured !== measures || drawn !== draws) throw new Error(`${what}: measured ${measured}, drawn ${drawn}`);
}

const name = signal("Ação: “São João” → 3 €");

describeScene("SystemLetters", (scene) => {
  scene.env({ platform: "android", viewport: { width: 400, height: 200, density: 1 }, inset: 0 });
  scene.css(`
    #page { width: 400px; height: 200px; background-color: #ffffff; }
    #name { position: absolute; left: 20px; top: 20px; font-size: 40px; line-height: 60px; color: #ff0000; }
    #next { position: absolute; left: 0px; top: 150px; width: 50px; height: 50px; }
  `);
  scene.root(() => (
    <div id="page">
      <div id="name">{name}</div>
      <div id="next" onClick={() => name.set(name.get() === "żж" ? "жż" : "żж")} />
    </div>
  ));

  scene.renderPixels();
  asked("covered by the font", 0, 0);

  // Two letters, a font size each: the boxes of a text that changes cost what they did.
  scene.action("other letters", (action) => { action.click("#next"); action.expectWorkToRespect({ written: 1, arranged: 1 }); });
  scene.expectLayout("#name").toMatchBox({ x: 20, y: 20, width: 80, height: 60 });
  // Baseline: 20 + 42 + floor((60 - 53) / 2).
  const base = 65;
  scene.expectPixel(30, base - 8).toBeColor("#ff0000", 2);
  scene.expectPixel(50, base - 8).toBeColor("#ffffff", 2);
  scene.expectPixel(70, base - 8).toBeColor("#ff0000", 2);
  asked("each letter once", 2, 2);

  scene.action("the same letters", (action) => { action.click("#next"); action.expectWorkToRespect({ written: 1, arranged: 1 }); });
  scene.expectPixel(30, base - 8).toBeColor("#ff0000", 2);
  asked("the same letters again", 2, 2);
});

console.log("TS_NATIVE_UI_SYSTEM_LETTERS_DONE");
