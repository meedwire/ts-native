import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";
// Porcentagem de width/min-width/max-width/margin resolve sobre a largura do BLOCO CONTEINER (content box do pai), nunca sobre a largura
// menos a margem do proprio item (CSS Sizing 3 §5.2.1) e nao soma a margem/padding/borda do item. Valores medidos no Chrome headless
// (pai 200px, margin-left 24px): coluna (a-e) e linha (h-j).
describeScene("flex_percent_basis", scene => {
  scene.env({ platform: "macos", viewport: { width: 400, height: 300, density: 1 }, backend: "software-reference", inset: 0 });
  scene.html(`<div id="p" class="p"><div id="a" class="a"></div><div id="b" class="b"></div><div id="c" class="c"></div><div id="d" class="d"></div><div id="e" class="e"></div></div>
  <div id="q" class="q"><div id="h" class="h"></div><div id="i" class="i"></div><div id="j" class="j"></div></div>`);
  scene.css(`.p{display:flex;flex-direction:column;align-items:flex-start;width:200px}
  .a{margin-left:24px;width:50%;height:10px}
  .b{margin-left:24px;padding:0 10px;width:50%;height:10px}
  .c{margin-left:24px;width:150px;max-width:50%;height:10px}
  .d{margin-left:24px;padding:0 10px;width:10px;min-width:90%;height:10px}
  .e{margin:0 24px;border:3px solid red;max-width:95%;width:300px;height:10px}
  .q{display:flex;flex-direction:row;width:200px;margin-top:100px}
  .h{margin-left:24px;width:50%;height:10px;flex:none}
  .i{margin-left:24px;max-width:50%;width:150px;flex:none;height:10px}
  .j{margin-left:24px;min-width:90%;width:10px;flex:none;height:10px}`);
  scene.expectLayout("#a").toMatchBox({ y: 0, x: 24, width: 100, height: 10 });
  scene.expectLayout("#b").toMatchBox({ y: 10, x: 24, width: 120, height: 10 });
  scene.expectLayout("#c").toMatchBox({ y: 20, x: 24, width: 100, height: 10 });
  scene.expectLayout("#d").toMatchBox({ y: 30, x: 24, width: 200, height: 10 });
  scene.expectLayout("#e").toMatchBox({ y: 40, x: 24, width: 196, height: 16 });

  scene.expectLayout("#h").toMatchBox({ y: 156, x: 24, width: 100, height: 10 });
  scene.expectLayout("#i").toMatchBox({ y: 156, x: 148, width: 100, height: 10 });
  scene.expectLayout("#j").toMatchBox({ y: 156, x: 272, width: 180, height: 10 });
});
console.log("FLEX_PERCENT_BASIS_DONE");
