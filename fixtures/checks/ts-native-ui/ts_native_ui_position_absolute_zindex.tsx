import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// position:absolute sai do fluxo (nao ocupa espaco, irmaos fecham o buraco),
// ancora no padding box do ancestral posicionado mais proximo (senao a viewport)
// e estica quando left+right / top+bottom sao dados.
describeScene("PositionAbsoluteGeometry", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 300, density: 1 }, backend: "software-reference" });
  scene.html(`
    <div id="p">
      <div id="before"></div>
      <div id="abs-tl"></div>
      <div id="abs-tr"></div>
      <div id="abs-stretch"></div>
      <div id="abs-pct"></div>
      <div id="after"></div>
    </div>
    <div id="plain"><div id="abs-root"></div></div>
  `);
  scene.css(`
    #p { position: relative; width: 200px; height: 150px; padding: 5px; border: 3px solid #000; margin: 10px; }
    #before { height: 20px; }
    #after { height: 30px; }
    #abs-tl { position: absolute; top: 10px; left: 20px; width: 40px; height: 40px; }
    #abs-tr { position: absolute; top: 4px; right: 6px; width: 30px; height: 30px; }
    #abs-stretch { position: absolute; top: 10px; left: 10px; right: 10px; bottom: 10px; }
    #abs-pct { position: absolute; left: 50%; top: 50%; width: 10px; height: 10px; }
    #plain { height: 40px; }
    #abs-root { position: absolute; top: 7px; left: 9px; width: 20px; height: 20px; }
  `);

  // Irmaos fecham o buraco: #after segue #before sem os absolutos no meio.
  // #p tem margem 10, borda 3, padding 5 => conteudo em (18,18).
  scene.expectLayout("#before").toMatchBox({ x: 18, y: 18, width: 200, height: 20 });
  scene.expectLayout("#after").toMatchBox({ x: 18, y: 38, width: 200, height: 30 });
  // Padding box de #p: x=13,y=13 (borda 3 fora), 210x160.
  scene.expectLayout("#abs-tl").toMatchBox({ x: 33, y: 23, width: 40, height: 40 });
  scene.expectLayout("#abs-tr").toMatchBox({ x: 13 + 210 - 6 - 30, y: 17, width: 30, height: 30 });
  scene.expectLayout("#abs-stretch").toMatchBox({ x: 23, y: 23, width: 190, height: 140 });
  scene.expectLayout("#abs-pct").toMatchBox({ x: 13 + 105, y: 13 + 80, width: 10, height: 10 });
  // Sem ancestral posicionado o bloco contenedor e a viewport: #abs-root ancora em (9,7)
  // e nao ocupa espaco em #plain.
  scene.expectLayout("#abs-root").toMatchBox({ x: 9, y: 7, width: 20, height: 20 });
  scene.expectLayout("#plain").toMatchBox({ x: 0, y: 186, width: 300, height: 40 });
});

// z-index ordena os posicionados; o de cima recebe o toque; posicionado pinta
// depois de nao posicionado e o hit-test segue a MESMA ordem.
describeScene("ZIndexPaintAndHitOrder", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 300, density: 1 }, backend: "software-reference" });
  scene.html(`
    <div id="box">
      <div id="z1"></div>
      <div id="z3"></div>
      <div id="z2"></div>
      <div id="neg"></div>
      <div id="flow"></div>
    </div>
  `);
  scene.css(`
    #box { position: relative; width: 200px; height: 200px; }
    #z1, #z2, #z3, #neg { position: absolute; width: 60px; height: 60px; }
    #z1 { left: 0; top: 0; z-index: 1; background-color: #ff0000; }
    #z3 { left: 20px; top: 20px; z-index: 3; background-color: #00ff00; }
    #z2 { left: 40px; top: 40px; z-index: 2; background-color: #0000ff; }
    #neg { left: 100px; top: 100px; z-index: -1; background-color: #ffff00; }
    #flow { width: 200px; height: 200px; background-color: #00ffff; }
  `);

  // z=3 por cima de z=1 e z=2 (que se sobrepoem), mesmo vindo antes no fonte.
  scene.expectHitTest({ x: 30, y: 30 }).toBe("#z3");
  scene.expectHitTest({ x: 10, y: 10 }).toBe("#z1");
  scene.expectHitTest({ x: 90, y: 90 }).toBe("#z2");
  scene.expectHitTest({ x: 45, y: 45 }).toBe("#z3");
  // Posicionado (z>=0) por cima do irmao em fluxo; o de z negativo fica ATRAS dele
  // (o #flow pinta por cima do #neg onde se sobrepoem).
  scene.expectHitTest({ x: 110, y: 110 }).toBe("#flow");
  scene.expectPaint().toContainCommands([
    { op: "drawRect", selector: "#flow", color: "#00ffff" },
    { op: "drawRect", selector: "#z1", color: "#ff0000" },
    { op: "drawRect", selector: "#z2", color: "#0000ff" },
    { op: "drawRect", selector: "#z3", color: "#00ff00" },
  ]);
});

console.log("TS_NATIVE_UI_POSITION_ABSOLUTE_ZINDEX_DONE");
