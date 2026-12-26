import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// Inserir linhas ANTES de um <input> desloca os comandos do campo: o indice do ANEL de foco (`ringCommandIndex`) ficava parado. O patch do
// campo (foco/desfoco, que reescreve a caixa do anel, 0x0 quando desfocado) passava a escrever no comando que agora mora naquele indice: a
// marca "!" do icone de erro do app de pedidos sumia (MIGRACAO.md, defeito 1; no host o ponto ou a marca de um dos icones ficava de fora).
// Aqui o aviso inserido antes do campo traz dois retangulos finos (marca 1x4 e ponto 1x1) e os dois tem de sobreviver a inserir, focar e desfocar.
const open = signal<boolean>(false);

function toggle(): void {
  open.set(!open.get());
}

function Aviso(): UINode {
  return (
    <div id="aviso" className="aviso">
      <div className="marca" />
      <div className="ponto" />
    </div>
  );
}

describeScene("SceneInputRingIndexShift", scene => {
  scene.env({ platform: "macos", viewport: { width: 300, height: 200, density: 1 }, backend: "software-reference", inset: 0, renderMode: "incremental" });
  scene.css(`
    #root { display: flex; flex-direction: column; width: 300px; height: 200px; background-color: #34302d; padding: 10px; }
    #btn { width: 40px; height: 20px; background-color: #336699; }
    .aviso { position: relative; width: 12px; height: 12px; margin-top: 8px; border: 1px solid #d8d0c8; }
    .marca { position: absolute; left: 4px; top: 2px; width: 1px; height: 4px; background-color: #d8d0c8; }
    .ponto { position: absolute; left: 4px; top: 7px; width: 1px; height: 1px; background-color: #d8d0c8; }
    .campo { display: block; width: 200px; height: 30px; margin-top: 8px; padding: 0; border: 0; background-color: #ffffff; color: #101010; font-size: 14px; }
  `);
  scene.root(() => (
    <div id="root">
      <div id="btn" onClick={toggle} />
      {open.get() ? <Aviso /> : null}
      <input id="campo" className="campo" />
    </div>
  ));
  scene.action("inserir o aviso antes do campo", action => {
    action.click("#btn");
    action.expectPaint().toContainCommands([
      { op: "drawRect", color: "#d8d0c8", width: 1, height: 4 },
      { op: "drawRect", color: "#d8d0c8", width: 1, height: 1 },
    ]);
  });
  scene.action("focar o campo: o anel escreve no seu proprio comando", action => {
    action.click("#campo");
    action.expectPaint().toContainCommands([
      { op: "drawRect", color: "#d8d0c8", width: 1, height: 4 },
      { op: "drawRect", color: "#d8d0c8", width: 1, height: 1 },
    ]);
  });
  scene.action("desfocar (clique fora): o anel some sem tocar nos vizinhos", action => {
    action.click("#btn");
    action.click("#btn");
    action.expectPaint().toContainCommands([
      { op: "drawRect", color: "#d8d0c8", width: 1, height: 4 },
      { op: "drawRect", color: "#d8d0c8", width: 1, height: 1 },
    ]);
  });
});

console.log("SCENE_INPUT_RING_INDEX_SHIFT_DONE");
