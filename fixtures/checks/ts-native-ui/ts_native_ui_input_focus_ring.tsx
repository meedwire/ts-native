import { console } from "native:console";
import { jsx, jsxs, Fragment } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// FOCO VISIVEL (KNOWN_ISSUES 332, fatia B): `outline`/`outline-offset`/`outline-color`/`caret-color` do autor, o anel de foco
// padrao do UA (`:focus-visible { outline: auto }`, como o Chrome) e `outline: none` desligando-o. O outline NAO ocupa layout
// (so o quadro de pixels da ponte real prova isso: renderPixels).
interface Frame {
  image: { channel(x: number, y: number, c: number): number };
}
function red(frame: Frame, x: number, y: number): boolean {
  return frame.image.channel(x, y, 0) > 200 && frame.image.channel(x, y, 1) < 60 && frame.image.channel(x, y, 2) < 60;
}
// Anel `auto` do UA: o azul do Chrome no macOS (rgb(0, 95, 204), medido em Chrome headless), 2 px junto a caixa, + halo branco de 1 px.
function dark(frame: Frame, x: number, y: number): boolean {
  return frame.image.channel(x, y, 0) < 40 && frame.image.channel(x, y, 1) > 70 && frame.image.channel(x, y, 1) < 120 && frame.image.channel(x, y, 2) > 170;
}
function green(frame: Frame, x: number, y: number): boolean {
  return frame.image.channel(x, y, 1) > 200 && frame.image.channel(x, y, 0) < 60 && frame.image.channel(x, y, 2) < 60;
}
function white(frame: Frame, x: number, y: number): boolean {
  return frame.image.channel(x, y, 0) > 240 && frame.image.channel(x, y, 1) > 240 && frame.image.channel(x, y, 2) > 240;
}
function count(frame: Frame, x0: number, y0: number, x1: number, y1: number, pred: (f: Frame, x: number, y: number) => boolean): number {
  let n = 0;
  for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) if (pred(frame, x, y)) n += 1;
  return n;
}

describeScene("InputFocusRing", scene => {
  scene.env({ platform: "macos", viewport: { width: 240, height: 240 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #tela { width: 240px; height: 240px; background-color: #ffffff; }
    input { position: absolute; left: 40px; width: 160px; height: 32px; padding: 0 8px; background-color: #ffffff; color: #101010; font-size: 14px; border: 0; }
    #autor { top: 20px; }
    #autor:focus { outline: 3px solid #ff0000; outline-offset: 4px; }
    #ua { top: 80px; }
    #sem { top: 140px; }
    #sem:focus { outline: none; }
    #cor { top: 200px; caret-color: #00ff00; }
  `);
  scene.root(() => (
    <div id="tela">
      <input id="autor" />
      <input id="ua" />
      <input id="sem" />
      <input id="cor" />
    </div>
  ));

  scene.action("outline do autor: anel vermelho de 3px a 4px da caixa, so com foco, sem ocupar layout", action => {
    const before = action.renderPixels();
    if (count(before, 20, 10, 220, 70, red) !== 0) throw new Error("outline apareceu sem foco");
    action.click("#autor");
    const after = action.renderPixels();
    // anel: x = 40-4-3 .. 40-4 = 33..36 (esq), meio vertical do campo (y = 36)
    if (!red(after, 34, 36) || !red(after, 35, 36)) throw new Error("faltou o anel a esquerda do campo");
    if (!red(after, 221, 36)) throw new Error("faltou o anel a direita do campo");
    if (!red(after, 120, 20 - 4 - 2)) throw new Error("faltou o anel acima do campo");
    // a folga (outline-offset) fica com o fundo da pagina
    if (!white(after, 38, 36)) throw new Error("a folga do outline-offset foi pintada");
    // nao ocupa layout: o campo de baixo nao se mexeu
    if (!white(after, 120, 76)) throw new Error("outline mexeu no layout");
  });

  scene.action("anel de foco do UA em campo sem outline do autor", action => {
    const before = action.renderPixels();
    if (count(before, 36, 78, 204, 114, dark) !== 0) throw new Error("anel do UA sem foco");
    action.click("#ua");
    const after = action.renderPixels();
    // 2px escuros colados fora da caixa (x = 38..39), meio vertical y = 96
    if (!dark(after, 38, 96) || !dark(after, 39, 96)) throw new Error("faltou o anel de foco do UA");
    if (!white(after, 36, 96)) throw new Error("o anel do UA passou de 2px + halo");
  });

  scene.action("outline: none do autor tira o anel do UA", action => {
    action.click("#sem");
    const after = action.renderPixels();
    if (count(after, 34, 138, 206, 176, dark) > 20) throw new Error("outline: none nao desligou o anel do UA");
  });

  scene.action("caret-color pinta o cursor", action => {
    action.click("#cor");
    const after = action.renderPixels();
    if (count(after, 44, 200, 60, 232, green) < 4) throw new Error("caret-color nao chegou ao cursor");
  });
});

console.log("INPUT_FOCUS_RING_DONE");
