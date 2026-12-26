import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// Filter Effects 1 e 2 na cena: as funções de cor, a ordem da lista, o desfoque que passa da borda, `backdrop-filter` recortado pelos
// cantos, o bloco que contém `fixed` e a transição entre listas. As telas inteiras contra o Chrome estão em fixtures/screens/css-filters.
describeScene("FiltersScene", scene => {
  scene.env({ platform: "macos", viewport: { width: 300, height: 200, density: 1 }, backend: "software-reference", inset: 0, renderMode: "incremental" });
  scene.css(`
    #tela { position: relative; width: 300px; height: 200px; background-color: #ffffff; --meio: 0.5; }
    .c { position: absolute; top: 10px; width: 40px; height: 40px; background-color: #ff0000; }
    #gray { left: 10px; filter: grayscale(1); }
    #invert { left: 60px; filter: invert(1); }
    #order { left: 110px; filter: invert(1) brightness(var(--meio)); }
    #other { left: 160px; filter: brightness(calc(1 / 2)) invert(1); }
    #half { left: 210px; filter: opacity(50%); }
    #blur { left: 20px; top: 80px; background-color: #000000; filter: blur(4px); }
    #dark { left: 120px; top: 70px; width: 60px; height: 60px; background-color: #000000; }
    #back { left: 110px; top: 60px; width: 80px; height: 80px; background-color: transparent; border-radius: 40px; backdrop-filter: invert(1); }
    #holder { left: 210px; top: 80px; background-color: #ffffff; filter: brightness(1); }
    #fixed { position: fixed; left: 0; top: 0; width: 20px; height: 20px; background-color: #0000ff; }
    #moving { left: 250px; top: 140px; filter: invert(0); transition: filter 1000ms linear; }
    #moving:hover { filter: invert(1); }
  `);
  scene.root(() => (
    <div id="tela">
      <div id="gray" className="c" /><div id="invert" className="c" /><div id="order" className="c" /><div id="other" className="c" /><div id="half" className="c" />
      <div id="blur" className="c" /><div id="dark" className="c" /><div id="back" className="c" />
      <div id="holder" className="c"><div id="fixed" /></div>
      <div id="moving" className="c" />
    </div>
  ));

  scene.expectPixel(30, 30).toBeColor("#363636ff", 1);
  scene.expectPixel(80, 30).toBeColor("#00ffffff", 1);
  scene.expectPixel(130, 30).toBeColor("#008080ff", 1);
  scene.expectPixel(180, 30).toBeColor("#7fffffff", 1);
  scene.expectPixel(230, 30).toBeColor("#ff8080ff", 1);
  // O meio da borda desfocada, e o que passou dela.
  scene.expectPixel(40, 100).toBeColor("#000000ff", 3);
  scene.expectPixel(20, 100).toBeColor("#7f7f7fff", 16);
  scene.expectPixel(16, 100).toBeColor("#d0d0d0ff", 16);
  // Invertido por dentro do círculo; no canto da caixa, fora dele, o fundo fica como estava.
  scene.expectPixel(150, 100).toBeColor("#ffffffff", 1);
  scene.expectPixel(115, 100).toBeColor("#000000ff", 1);
  scene.expectPixel(112, 62).toBeColor("#ffffffff", 1);
  // O filtro contém o que é fixo.
  scene.expectPixel(215, 85).toBeColor("#0000ffff", 1);
  scene.script("a transição passa pelo meio da lista", `
    expect pixel 270 160 #ff0000 1
    hover 270 160
    advance 500
    expect pixel 270 160 #808080 2
    advance 600
    expect pixel 270 160 #00ffff 1
  `);
});

// De um filtro para outro nada é arrumado. O primeiro faz da caixa o bloco que contém o que é fixo, como `transform`: ela e a de fora passam
// pelo layout, e mais ninguém. O filtro de cor de uma caixa sozinha não desenha nada a mais.
for (const filter of ["none", "grayscale(1) invert(0.2)"]) {
  describeScene("FilterCost " + filter, scene => {
    scene.env({ platform: "macos", viewport: { width: 200, height: 120, density: 1 }, backend: "software-reference", inset: 0, renderMode: "incremental" });
    scene.css(`
      #tela { width: 200px; height: 120px; background-color: #ffffff; }
      #a { width: 40px; height: 40px; background-color: #ff0000; filter: ${filter}; }
      #a:hover { filter: sepia(1); }
    `);
    scene.root(() => <div id="tela"><div id="a" /></div>);
    scene.expectPerformance().toRespect({ drawCalls: 2 });
    scene.action("outro filtro", action => {
      action.hover("#a");
      action.expectWorkToRespect({ written: 1, arranged: filter === "none" ? 2 : 0 });
    });
  });
}

console.log("TS_NATIVE_UI_SCENE_FILTERS_DONE");
