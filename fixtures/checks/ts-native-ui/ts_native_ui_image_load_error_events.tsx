import { console } from "native:console";
import { signal, type UIImageEvent, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene, fixture } from "@meedwire/ts-native-ui-test/scene-api";

// `load` e `error` saem uma vez por elemento, depois que a imagem esta pronta ou perdida, com a origem escolhida e o motivo.
const events: string[] = [];
const source = signal<string>("ok.png");
const count = signal<number>(0);

function heard(event: UIImageEvent): void {
  events.push(event.type + " " + event.src + " " + event.naturalWidth + "x" + event.naturalHeight + (event.reason.length > 0 ? " " + event.reason : ""));
  count.set(events.length);
}
function check(label: string, expected: string): void {
  const got = events.join("|");
  if (got !== expected) throw new Error(label + ": esperado '" + expected + "', recebido '" + got + "'");
}

function Boa(): UINode { return <img id="boa" src={source.get()} onLoad={heard} onError={heard} />; }

describeScene("ImageLoadErrorEvents", scene => {
  scene.env({ platform: "android", viewport: { width: 200, height: 200, density: 1 }, backend: "software-reference", inset: 0 });
  scene.assets({
    "ok.png": fixture.image({ width: 64, height: 48, fill: "#334455" }),
    "outra.png": fixture.image({ width: 10, height: 10, fill: "#556677" }),
    "ruim.png": fixture.brokenImage({ reason: "decodificacao falhou" }),
  });
  scene.css("#host { width: 200px; } img { display: block; width: 40px; height: 40px; } #conta { height: 20px; line-height: 20px; }");
  scene.root(() => (
    <div id="host">
      <Boa />
      <img id="ruim" src="ruim.png" onLoad={heard} onError={heard} />
      <img id="recusada" src="javascript:alert(1)" onLoad={heard} onError={heard} />
      <div id="conta">{count}</div>
    </div>
  ));
  scene.expectPaint().toContainCommands([{ op: "drawImage", selector: "#boa", src: "ok.png" }]);
  scene.expectPaint().notToContainCommands([{ op: "drawImage", selector: "#ruim" }, { op: "drawImage", selector: "#recusada" }]);
  // O que o evento muda aparece na tela.
  scene.expectText("#conta").toHaveLines([{ text: "3", x: 0, y: 120, height: 20 }]);

  scene.action("um quadro a mais nao repete nada", action => {
    action.advanceTime(500);
    events.sort();
    check("um evento por imagem", "error javascript:alert(1) 0x0 esquema nao suportado|error ruim.png 0x0 decodificacao falhou|load ok.png 64x48");
  });
  scene.action("outra origem, outro evento", action => {
    events.splice(0);
    source.set("outra.png");
    action.expectPaintToContainCommands([{ op: "drawImage", selector: "#boa", src: "outra.png" }]);
    check("troca de origem", "load outra.png 10x10");
  });
});
console.log("TS_NATIVE_UI_IMAGE_LOAD_ERROR_EVENTS_DONE");
