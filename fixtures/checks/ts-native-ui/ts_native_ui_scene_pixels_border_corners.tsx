import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// Borda por lado + raio por canto (CSS Backgrounds 3, 5.2 e 5.3). Seis caixas de 60x40, pixel do
// quadro desenhado sem janela. Valores conferidos na geometria do Chrome:
// curva externa = raio; curva interna = raio - largura do lado (por eixo, >= 0); lado de largura 0 nao pinta; a junção de lados
// de cor diferente e a diagonal do canto externo ao canto interno; o filho de `overflow: hidden` recorta na curva interna.
function pixelsScene(platform: "macos" | "android"): void {
  describeScene("PixelsBorderCorners-" + platform, scene => {
    scene.env({ platform, viewport: { width: 330, height: 130, density: 1 }, backend: "software-reference", inset: 0 });
    scene.css(`
      #tela { width: 330px; height: 130px; background-color: #ffffff; }
      .c { position: absolute; box-sizing: border-box; width: 60px; height: 40px; background-color: #0000ff; border-style: solid; border-color: #ff0000; }
      #a { left: 10px; top: 10px; border-width: 2px; border-radius: 16px; }
      #b { left: 90px; top: 10px; border-width: 1px 0px 1px 1px; border-radius: 8px 0px 0px 8px; }
      #c { left: 170px; top: 10px; border-width: 2px 4px 6px 8px; border-radius: 12px; }
      #d { left: 10px; top: 70px; border-width: 8px; border-color: #ff0000 #00ff00 #0000ff #ffff00; background-color: #cccccc; }
      #e { left: 90px; top: 70px; border-width: 4px; border-radius: 16px; border-color: #ff0000 #00ff00 #00ff00 #00ff00; background-color: #cccccc; }
      #f { left: 170px; top: 70px; border-width: 0px 0px 0px 4px; border-radius: 12px; }
      #g { left: 250px; top: 70px; border-width: 3px 0px 3px 3px; border-radius: 12px 0px 0px 12px; overflow: hidden; }
      #gk { position: absolute; left: 0px; top: 0px; width: 100%; height: 100%; background-color: #00aa00; }
    `);
    scene.root(() => (
      <div id="tela">
        <div id="a" className="c" />
        <div id="b" className="c" />
        <div id="c" className="c" />
        <div id="d" className="c" />
        <div id="e" className="c" />
        <div id="f" className="c" />
        <div id="g" className="c"><div id="gk" /></div>
      </div>
    ));

    // a: raio e borda uniformes (regressao). Fora da curva = fundo da pagina; anel = vermelho; dentro = azul.
    scene.expectPixel(10, 10).toBeColor("#ffffffff", 3);
    scene.expectPixel(15, 15).toBeColor("#ff0000ff", 3);
    scene.expectPixel(18, 18).toBeColor("#0000ffff", 3);
    scene.expectPixel(40, 10).toBeColor("#ff0000ff", 3);
    scene.expectPixel(69, 49).toBeColor("#ffffffff", 3);

    // b: raio so a esquerda + borda sem o lado direito (o caso do cartao dos campos do app de pedidos). O canto de fora e fundo da
    // pagina, nao a cor da borda.
    scene.expectPixel(90, 10).toBeColor("#ffffffff", 3);
    scene.expectPixel(90, 49).toBeColor("#ffffffff", 3);
    scene.expectPixel(90, 17).toBeColor("#ff0000ff", 8);
    scene.expectPixel(90, 30).toBeColor("#ff0000ff", 3);
    scene.expectPixel(91, 30).toBeColor("#0000ffff", 3);
    scene.expectPixel(120, 10).toBeColor("#ff0000ff", 3);
    scene.expectPixel(120, 11).toBeColor("#0000ffff", 3);
    // lado direito de largura 0: o fundo vai ate a borda, sem faixa vermelha; cantos retos
    scene.expectPixel(149, 30).toBeColor("#0000ffff", 3);
    scene.expectPixel(149, 11).toBeColor("#0000ffff", 3);
    scene.expectPixel(149, 10).toBeColor("#ff0000ff", 3);
    scene.expectPixel(149, 49).toBeColor("#ff0000ff", 3);

    // c: larguras diferentes por lado (2 4 6 8) com raio 12: curva interna elíptica (rx = 12 - 8, ry = 12 - 2)
    scene.expectPixel(170, 10).toBeColor("#ffffffff", 3);
    scene.expectPixel(200, 10).toBeColor("#ff0000ff", 3);
    scene.expectPixel(200, 12).toBeColor("#0000ffff", 3);
    scene.expectPixel(176, 30).toBeColor("#ff0000ff", 3);
    scene.expectPixel(178, 30).toBeColor("#0000ffff", 3);
    scene.expectPixel(226, 30).toBeColor("#ff0000ff", 3);
    scene.expectPixel(225, 30).toBeColor("#0000ffff", 3);
    scene.expectPixel(200, 49).toBeColor("#ff0000ff", 3);
    scene.expectPixel(200, 43).toBeColor("#0000ffff", 3);
    scene.expectPixel(178, 13).toBeColor("#ff0000ff", 3);
    scene.expectPixel(179, 22).toBeColor("#0000ffff", 3);

    // d: cores por lado, raio 0: a junção e a diagonal do canto externo ao interno
    scene.expectPixel(11, 75).toBeColor("#ffff00ff", 3);
    scene.expectPixel(15, 71).toBeColor("#ff0000ff", 3);
    scene.expectPixel(68, 75).toBeColor("#00ff00ff", 3);
    scene.expectPixel(64, 71).toBeColor("#ff0000ff", 3);
    scene.expectPixel(11, 104).toBeColor("#ffff00ff", 3);
    scene.expectPixel(15, 108).toBeColor("#0000ffff", 3);
    scene.expectPixel(40, 90).toBeColor("#ccccccff", 3);

    // e: cores por lado + raio 16: a junção segue a diagonal por baixo da curva
    scene.expectPixel(90, 70).toBeColor("#ffffffff", 3);
    scene.expectPixel(102, 71).toBeColor("#ff0000ff", 3);
    scene.expectPixel(91, 82).toBeColor("#00ff00ff", 3);
    scene.expectPixel(120, 71).toBeColor("#ff0000ff", 3);
    scene.expectPixel(120, 90).toBeColor("#ccccccff", 3);

    // f: so a borda esquerda, raio 12: a borda afina na curva; topo e fundo sem borda
    scene.expectPixel(170, 70).toBeColor("#ffffffff", 3);
    scene.expectPixel(171, 90).toBeColor("#ff0000ff", 3);
    scene.expectPixel(178, 90).toBeColor("#0000ffff", 3);
    scene.expectPixel(200, 70).toBeColor("#0000ffff", 3);
    scene.expectPixel(173, 76).toBeColor("#ff0000ff", 3);
    scene.expectPixel(178, 74).toBeColor("#0000ffff", 3);

    // g: overflow hidden: o filho recorta na curva interna da caixa de preenchimento (anel fica vermelho, nao verde)
    scene.expectPixel(250, 70).toBeColor("#ffffffff", 3);
    scene.expectPixel(254, 74).toBeColor("#ff0000ff", 3);
    scene.expectPixel(256, 76).toBeColor("#00aa00ff", 3);
    scene.expectPixel(280, 90).toBeColor("#00aa00ff", 3);

    scene.expectFailureToContain("cor errada", inner => {
      inner.expectPixelToBeColor(90, 10, "#ff0000ff", 3);
    }, ["pixel (90,10)"]);
  });
}

pixelsScene("macos");
pixelsScene("android");
console.log("PIXELS_BORDER_CORNERS_DONE");
