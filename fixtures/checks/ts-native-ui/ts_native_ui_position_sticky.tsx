import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// CSS Position 3 §3.4: `position: sticky` fica a `top` da borda do contenedor de rolagem mais proximo enquanto o
// pai o contem, e nunca sai da caixa de conteudo do pai. O layout do fluxo NAO muda (ele ocupa o lugar natural).
describeScene("PositionStickyTop", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 300, density: 1 }, backend: "software-reference" });
  scene.html(`
    <div id="sc">
      <div id="sec">
        <div id="head"></div>
        <div class="r" id="r1"></div>
        <div class="r" id="r2"></div>
        <div class="r" id="r3"></div>
        <div class="r" id="r4"></div>
        <div class="r" id="r5"></div>
      </div>
      <div id="after"></div>
    </div>
  `);
  scene.css(`
    #sc { width: 200px; height: 100px; overflow-y: auto; background-color: #111111; }
    #head { position: sticky; top: 0; height: 20px; background-color: #ff0000; }
    .r { height: 40px; background-color: #333333; }
    #after { height: 160px; background-color: #00ff00; }
  `);
  // sem rolar: no lugar natural, e os irmaos nao mexem (o sticky ocupa 20px do fluxo)
  scene.expectLayout("#head").toMatchBox({ x: 0, y: 0, width: 200, height: 20 });
  scene.expectLayout("#r1").toMatchBox({ x: 0, y: 20, width: 200, height: 40 });
  scene.action("rolar 50", action => {
    action.scroll("#sc", { deltaY: 50 });
    // a posicao natural seria y = -50: gruda em 0
    action.expectLayout("#head").toMatchBox({ x: 0, y: 0, width: 200, height: 20 });
    action.expectLayout("#r1").toMatchBox({ x: 0, y: -30, width: 200, height: 40 });
    action.expectHitTest({ x: 10, y: 10 }).toBe("#head");
    // r1 esta em -30..10 e o sticky em 0..20: onde se sobrepoem (y < 10), o posicionado recebe
    action.expectHitTest({ x: 10, y: 5 }).toBe("#head");
  });
  scene.action("rolar ate o pai terminar", action => {
    // 50 (acao anterior) + 160 = 210 de scrollTop
    action.scroll("#sc", { deltaY: 160 });
    // o pai (#sec, 220px) agora termina em y = 10: o sticky nao passa do fundo do pai (10 - 20 = -10)
    action.expectLayout("#head").toMatchBox({ x: 0, y: -10, width: 200, height: 20 });
    action.expectHitTest({ x: 10, y: 5 }).toBe("#head");
    action.expectHitTest({ x: 10, y: 15 }).toBe("#after");
  });
});

console.log("TS_NATIVE_UI_POSITION_STICKY_DONE");
