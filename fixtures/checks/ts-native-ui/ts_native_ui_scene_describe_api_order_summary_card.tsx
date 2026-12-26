import { console } from "native:console";
import { describeScene, fixture } from "@meedwire/ts-native-ui-test/scene-api";

describeScene("OrderSummaryCard", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 360, height: 800, density: 3 },
    colorScheme: "dark",
    locale: "pt-BR",
    fontScale: 1,
    backend: "software-reference",
    inset: 0,
  });

  scene.assets({
    "thumb.png": fixture.image({ width: 88, height: 88, fill: "#f97316" }),
  });

  scene.html(`
    <div id="card">
      <img id="thumb" src="thumb.png" />
      <div id="content">
        <span id="status">Em preparo</span>
        <span id="title">Pedido #1024</span>
        <span id="description">2 itens - Mesa 4</span>
      </div>
    </div>
  `);

  scene.css(`
    #card {
      display: flex;
      flex-direction: row;
      width: 328px;
      min-height: 112px;
      padding: 12px;
      gap: 12px;
      box-sizing: border-box;
      background-color: #202020;
      border-radius: 18px;
    }
    #thumb {
      width: 88px;
      height: 88px;
      border-radius: 14px;
    }
    #content {
      flex: 1;
      height: 88px;
      display: flex;
      flex-direction: column;
    }
    #status {
      width: 204px;
      height: 16px;
      font-size: 12px;
      line-height: 16px;
      color: #f97316;
    }
    #title {
      width: 204px;
      height: 22px;
      margin-top: 4px;
      font-size: 18px;
      line-height: 22px;
      color: #ffffff;
    }
    #description {
      width: 204px;
      height: 18px;
      margin-top: 6px;
      font-size: 14px;
      line-height: 18px;
      color: #a3a3a3;
    }
  `);

  scene.expectComputedStyle("#card").toMatch({
    display: "flex",
    width: 328,
    padding: 12,
    gap: 12,
    borderRadius: 18,
    backgroundColor: "#202020",
  });

  scene.expectLayout("#card").toMatchBox({ x: 0, y: 0, width: 328, height: 112 });
  scene.expectLayout("#thumb").toMatchBox({ x: 12, y: 12, width: 88, height: 88 });
  scene.expectLayout("#content").toMatchBox({ x: 112, y: 12, width: 204, height: 88 });

  scene.expectText("#title").toHaveLines([
    { text: "Pedido #1024", x: 112, y: 32, height: 22 },
  ]);

  scene.expectPaint().toContainCommands([
    { op: "drawRoundedRect", selector: "#card", color: "#202020", radius: 18 },
    { op: "drawImage", selector: "#thumb", src: "thumb.png", radius: 14 },
    { op: "drawText", selector: "#title", text: "Pedido #1024" },
  ]);

  scene.expectHitTest({ x: 40, y: 40 }).toBe("#thumb");
  scene.expectHitTest({ x: 150, y: 45 }).toBe("#title");
  scene.expectPerformance().toRespect({ layoutElements: 500, drawCalls: 8 });
  scene.expectFrame().toMatch({ parity: true });
});

console.log("TS_NATIVE_UI_SCENE_DESCRIBE_API_ORDER_SUMMARY_CARD_DONE");
