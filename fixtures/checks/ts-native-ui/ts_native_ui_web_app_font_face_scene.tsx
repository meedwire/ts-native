import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";
import { NTUI_TEST_BOLD, NTUI_TEST_ITALIC, NTUI_TEST_REGULAR } from "../../assets/fonts/ntui-test.bake.ts";

// `@font-face` + `font-family` no CSS da CENA, do mesmo jeito que na web: a largura e a quebra de linha do texto vem da
// fonte declarada. NtuiTest (fixtures/assets/fonts): A = V = 1000/1000 em, kerning AV/VA = -120, bold +150, italico -100,
// sem digitos (vem do Roboto). Nenhum handler chamado a mao, nenhum stub: CSS -> cascata -> layout -> pintura.

const FACES_CSS = `
  @font-face { font-family: "NtuiTest"; src: url("fonts/NtuiTest-Regular.ttf"); font-weight: 400; font-style: normal; }
  @font-face { font-family: "NtuiTest"; src: url("fonts/NtuiTest-Bold.ttf"); font-weight: 700; font-style: normal; }
  @font-face { font-family: "NtuiTest"; src: url("fonts/NtuiTest-Italic.ttf"); font-weight: 400; font-style: italic; }
  @font-face { font-family: "NtuiOnly"; src: url("fonts/NtuiTest-Regular.ttf"); font-weight: 400; }
  .t { display: inline-block; font-size: 20px; line-height: 24px; font-family: NaoExiste, NtuiTest, sans-serif; }
  .row { display: block; }
  #bold { font-weight: 700; }
  #italic { font-style: italic; }
  #semibold { font-weight: 600; }
  #medium { font-weight: 500; }
  #only { font-family: NtuiOnly; font-weight: 700; }
  #nofont { font-family: NaoExiste; }
  #wide { font-family: NtuiTest; }
  #plain { font-family: sans-serif; }
`;
const FONTS = [
  { path: "fonts/NtuiTest-Regular.ttf", bake: NTUI_TEST_REGULAR },
  { path: "fonts/NtuiTest-Bold.ttf", bake: NTUI_TEST_BOLD },
  { path: "fonts/NtuiTest-Italic.ttf", bake: NTUI_TEST_ITALIC },
];

describeScene("AppFontFaceMeasure", scene => {
  scene.env({ platform: "macos", viewport: { width: 400, height: 300, density: 1 }, backend: "software-reference" });
  scene.fonts(FONTS);
  scene.html(`
    <div class="row"><div id="regular" class="t">AVAVAV</div></div>
    <div class="row"><div id="bold" class="t">AVAVAV</div></div>
    <div class="row"><div id="italic" class="t">AVAVAV</div></div>
    <div class="row"><div id="semibold" class="t">AVAVAV</div></div>
    <div class="row"><div id="medium" class="t">AVAVAV</div></div>
    <div class="row"><div id="only" class="t">AVAVAV</div></div>
    <div class="row"><div id="nofont" class="t">AVAVAV</div></div>
    <div class="row"><div id="digit" class="t">1</div></div>
    <div class="row"><div id="symbol" class="t">⌘</div></div>
  `);
  scene.css(FACES_CSS);
  // largura = soma dos avancos do TTF declarado (unidades/1000 x 20 px) com o kerning GPOS
  scene.expectLayout("#regular").toMatchBox({ x: 0, y: 0, width: 108, height: 24 });
  scene.expectLayout("#bold").toMatchBox({ x: 0, y: 24, width: 126, height: 24 });
  scene.expectLayout("#italic").toMatchBox({ x: 0, y: 48, width: 96, height: 24 });
  scene.expectLayout("#semibold").toMatchBox({ x: 0, y: 72, width: 126, height: 24 });
  scene.expectLayout("#medium").toMatchBox({ x: 0, y: 96, width: 108, height: 24 });
  // so a face 400 declarada: 700 NAO e sintetizado, mede e desenha a 400
  scene.expectLayout("#only").toMatchBox({ x: 0, y: 120, width: 108, height: 24 });
  // glifo ausente do TTF: avanco do fallback na mesma face (563/1000 em x 20 px = 11,26 -> 721/64)
  // familia inexistente (sem face): cai no padrao, mede com o Roboto (75,328125 px), nao com a fonte do app
  scene.expectLayout("#nofont").toMatchBox({ x: 0, y: 144, width: 75.328125, height: 24 });
  scene.expectLayout("#digit").toMatchBox({ x: 0, y: 168, width: 721 / 64, height: 24 });
  // simbolo que a fonte do app nao tem: medida do Roboto embutido (1 em)
  scene.expectLayout("#symbol").toMatchBox({ x: 0, y: 192, width: 20, height: 24 });
  scene.expectPaint().toContainCommands([
    { op: "drawText", selector: "#regular", text: "AVAVAV" },
    { op: "drawText", selector: "#bold", text: "AVAVAV" },
  ]);
});

describeScene("AppFontFaceWrap", scene => {
  scene.env({ platform: "macos", viewport: { width: 400, height: 300, density: 1 }, backend: "software-reference" });
  scene.fonts(FONTS);
  scene.html(`
    <div id="wide" class="box">AVAV AVAV AVAV AVAV</div>
    <div id="plain" class="box">AVAV AVAV AVAV AVAV</div>
  `);
  scene.css(`${FACES_CSS} .box { width: 120px; font-size: 20px; line-height: 24px; }`);
  // NtuiTest: "AVAV" = 72,8 px e "AVAV AVAV" = 157,6 px > 120: uma palavra por linha -> 4 linhas. Roboto: "AVAV AVAV" = 105,9 px
  // cabe em 120 -> 2 linhas. A quebra de linha muda com a fonte declarada.
  scene.expectLayout("#wide").toMatchBox({ x: 0, y: 0, width: 120, height: 96 });
  scene.expectLayout("#plain").toMatchBox({ x: 0, y: 96, width: 120, height: 48 });
});

console.log("TS_NATIVE_UI_WEB_APP_FONT_FACE_SCENE_DONE");
