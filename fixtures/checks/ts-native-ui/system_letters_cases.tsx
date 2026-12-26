import { mem } from "native:mem";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { setAtlas } from "@meedwire/ts-native-ui-engine/box-tree/ink";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { CANVAS_HEIGHT, CANVAS_WIDTH, PEN_X, PEN_Y, SYSTEM_SIZE, setSystemLetters, type SystemLetters } from "@meedwire/ts-native-ui-engine/box-tree/system-letters";
import { FONT_ATLAS_SANS_SERIF } from "@meedwire/ts-native-ui-engine/text/generated/font-atlas-sans-serif";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// The letters that a system lends: where the ink of each is, not how the font of this version looks. Each system has its fixture, that calls
// `checkSystemLetters`.
const bytes = reserveRegion(64), canvas = reserveRegion(CANVAS_WIDTH * CANVAS_HEIGHT * 4);
function check(what: string, ok: boolean): void { if (!ok) throw new Error(what); }
function put(letter: string): number {
  for (let i = 0; i < letter.byteLength; i++) mem.writeU8(bytes, i, letter.byteAt(i));
  return letter.byteLength;
}
let letters: SystemLetters;
function wide(letter: string, bold = false): number { return letters.measure(bytes, put(letter), bold); }
function draw(letter: string, bold = false): number {
  mem.fill(canvas, 0, CANVAS_WIDTH * CANVAS_HEIGHT * 4);
  return letters.draw(bytes, put(letter), bold, canvas);
}
// How much ink there is in a part of the canvas, in font sizes from the pen: 1 = all of it.
function ink(left: number, top: number, right: number, bottom: number): number {
  let sum = 0, count = 0;
  for (let y = Math.round(PEN_Y + top * SYSTEM_SIZE); y < Math.round(PEN_Y + bottom * SYSTEM_SIZE); y++) {
    for (let x = Math.round(PEN_X + left * SYSTEM_SIZE); x < Math.round(PEN_X + right * SYSTEM_SIZE); x++) { sum += mem.readU8(canvas, y * CANVAS_WIDTH + x); count += 1; }
  }
  return sum / count / 255;
}

// FOREHEAD: the color of the face up there.
export function checkSystemLetters(lent: SystemLetters, forehead: string): void {
  letters = lent;
  const ge = wide("Г");
  check(`the width of Г: ${ge}`, ge > 0.4 && ge < 0.75);
  check("Г is drawn", draw("Г") === 1);
  // A stem at the left from the baseline up and a bar at the top: upright and not mirrored.
  check(`the stem of Г: ${ink(0.05, -0.3, 0.2, 0)}`, ink(0.05, -0.3, 0.2, 0) > 0.3);
  check("nothing under its bar", ink(0.3, -0.4, ge, 0) === 0);
  check(`the bar of Г: ${ink(0.25, -0.72, ge - 0.1, -0.6)}`, ink(0.25, -0.72, ge - 0.1, -0.6) > 0.3);
  check("nothing under the baseline", ink(-0.2, 0.03, 1, 0.8) === 0);
  const stem = ink(0, -0.3, 0.3, 0);
  check("bold is heavier", draw("Г", true) === 1 && ink(0, -0.3, 0.3, 0) > stem * 1.2 && wide("Г", true) > 0.4);

  for (const letter of ["ł", "ő", "ş", "ж", "Я", "Ω", "λ", "ế"]) {
    const width = wide(letter);
    check(`${letter}: ${width}`, width > 0.2 && width < 1.1 && draw(letter) === 1 && ink(0, -0.55, width, 0) > 0.1);
  }
  // An ideograph is as wide as it is tall.
  for (const letter of ["中", "日", "あ", "한"]) {
    const width = wide(letter);
    check(`${letter}: ${width}`, width > 0.8 && width < 1.1 && draw(letter) === 1 && ink(0, -0.85, width, 0.1) > 0.1);
  }
  // One letter of two code points is as wide as the same one in one, and has the same drawing.
  check("a mark over its letter", Math.abs(wide("ж\u0301") - wide("ж")) < 0.02 && wide("ń") === wide("n\u0301"));
  check("nobody has it", wide("\u{10fffe}") < 0);

  // In color, one drawing for a whole sequence: a yellow face, and a flag that is not two letters.
  const face = wide("🙂");
  check(`the width of the face: ${face}`, face > 0.9 && face < 1.5);
  check("the face has its own colors", draw("🙂") === 2);
  const brow = canvas + (Math.round(PEN_Y - 0.6 * SYSTEM_SIZE) * CANVAS_WIDTH + Math.round(PEN_X + face / 2 * SYSTEM_SIZE)) * 4;
  const [red, green, blue, alpha] = [mem.readU8(brow, 0), mem.readU8(brow, 1), mem.readU8(brow, 2), mem.readU8(brow, 3)];
  check(`the forehead is yellow: ${red} ${green} ${blue} ${alpha}`, alpha === 255 && red > 220 && green > 150 && blue < 160);
  check("nothing at the corner", mem.readU32(canvas, 0) === 0);
  for (const letter of ["🇧🇷", "👨\u200d👩\u200d👧", "👍🏽", "❤\ufe0f"]) check(`${letter} is one letter: ${wide(letter)}`, Math.abs(wide(letter) - face) < 0.05 && draw(letter) === 2);

  setAtlas(0, FONT_ATLAS_SANS_SERIF);
  setSystemLetters(letters);
  describeScene("SystemLetters", (scene) => {
    scene.env({ platform: "macos", viewport: { width: 400, height: 200, density: 1 }, inset: 0 });
    scene.css(`
      #page { width: 400px; height: 200px; background-color: #ffffff; }
      #face { position: absolute; left: 200px; top: 20px; font-size: 100px; line-height: 100px; color: #0000ff; white-space: nowrap; }
      #name { position: absolute; left: 20px; top: 20px; font-size: 100px; line-height: 100px; color: #ff0000; white-space: nowrap; }
    `);
    scene.root(() => <div id="page"><div id="name">ГГ</div><div id="face">🙂</div></div>);
    // Baseline: 20 + 105 + floor((100 - 132) / 2). A capital is 70 tall.
    const base = 109, second = 20 + ge * 100;
    scene.expectPixel(32, base - 20).toBeColor("#ff0000", 60);
    scene.expectPixel(32, base - 3).toBeColor("#ff0000", 60);
    scene.expectPixel(second + 12, base - 20).toBeColor("#ff0000", 60);
    scene.expectPixel(second + ge * 50, base - 66).toBeColor("#ff0000", 60);
    scene.expectPixel(second + ge * 50, base - 20).toBeColor("#ffffff", 0);
    scene.expectPixel(second + ge * 50, base - 78).toBeColor("#ffffff", 0);
    scene.expectPixel(32, base + 5).toBeColor("#ffffff", 0);
    scene.expectPixel(200 + face * 50, base - 60).toBeColor(forehead, 40);
    scene.expectPixel(202, base - 80).toBeColor("#ffffff", 0);
  });
}
