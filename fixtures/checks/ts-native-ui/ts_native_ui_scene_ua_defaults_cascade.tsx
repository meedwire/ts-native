import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// Padroes do UA por tag como a camada de MENOR prioridade da cascata (folha de UA do Chrome, html.css): valem em QUALQUER
// profundidade quando o autor nao declara, e qualquer regra de autor vence. Cobre `section` (display: block), `button`
// (inline-block), `h1` (font-size 2em do PAI, margem .67em do PROPRIO elemento) e `p` (margem 1em). O custo dos padroes por
// elemento e o da tabela de estilos do motor, um estilo por combinacao distinta;
// os valores contra o Chrome estao na regua `fixtures/screens/css-conformance` (casos `ua-*`).
describeScene("SceneUaDefaultsCascade", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 200, height: 400, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0.5,
  });

  scene.css(`
    #root { display: block; width: 200px; height: 400px; background-color: #050505; color: #ffffff; }
    .row { display: block; height: 40px; }
    .box { height: 10px; }
    .fixed { width: 50px; height: 20px; }
    .as-inline { display: inline-block; width: 30px; height: 20px; }
    .tall { line-height: 2; margin: 0; }
    .small { font-size: 10px; }
    .big { font-size: 20px; }
    .pad { padding-top: 1px; }
  `);

  scene.root(() => (
    <div id="root">
      <div className="row"><section id="s-default" className="box" /></div>
      <div className="row"><section id="s-author" className="as-inline" /></div>
      <div className="row"><button id="button" className="fixed" /></div>
      <h1 id="h1-default" className="tall">Ag</h1>
      <h1 id="h1-author" className="tall small">Ag</h1>
      <div className="big"><h1 id="h1-nested" className="tall">Ag</h1></div>
      <div className="pad"><p id="p-default" className="box" /></div>
      <button id="button-label" value="Ok" />
      <section id="section-label">Ok</section>
    </div>
  ));

  // `section`: display: block do UA (ocupa a linha).
  scene.expectLayout("#s-default").toMatchBox({ x: 0, y: 0, width: 200, height: 10 });
  // Regra de autor vence o UA: `display: inline-block` com largura propria.
  scene.expectLayout("#s-author").toMatchBox({ x: 0, y: 40, width: 30, height: 20 });
  // `button`: inline-block do UA, border-box com padding 1px 6px e borda 2px; a largura declarada vale inteira.
  scene.expectLayout("#button").toMatchBox({ x: 0, y: 80, width: 50, height: 20 });
  // `color` do UA do button (buttontext, preto) NAO herda do pai branco; `section` herda.
  scene.expectPaint().toContainCommands([
    { op: "drawText", selector: "#button-label", text: "Ok", color: "#000000" },
    { op: "drawText", selector: "#section-label", text: "Ok", color: "#ffffff" },
  ]);
  // `h1` na RAIZ da cena: 2em de 16 = 32; `line-height: 2` => 64. Autor `font-size: 10px` => 20.
  scene.expectLayout("#h1-default").toMatchBox({ x: 0, y: 120, width: 200, height: 64 });
  scene.expectLayout("#h1-author").toMatchBox({ x: 0, y: 184, width: 200, height: 20 });
  // `h1` DENTRO de um pai de 20px: 2em do PAI = 40; `line-height: 2` => 80.
  scene.expectLayout("#h1-nested").toMatchBox({ x: 0, y: 204, width: 200, height: 80 });
  // `p`: margem 1em (16px) do UA; o pai com `padding-top: 1px` impede o colapso => y = 284 + 1 + 16.
  scene.expectLayout("#p-default").toMatchBox({ x: 0, y: 301, width: 200, height: 10 });
});

console.log("SCENE_UA_DEFAULTS_CASCADE_DONE");
