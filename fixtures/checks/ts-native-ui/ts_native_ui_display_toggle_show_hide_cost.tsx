import { console } from "native:console";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// O menor caso possivel do painel que aparece e some, na forma de
// um app de prova que saiu do repositório (mesmas regras; aqui a #tela tem
// 360x640 fixos, la 100%x100%).
//
// Sem texto, sem imagem, sem scroll, sem rota. Tres filhos: o botao, o painel que
// alterna display:none, e a lista que refluxa quando ele muda.
//
// O custo e a prova: abrir ou fechar escreve so o painel e as linhas dele, e a lista, que muda de lugar,
// nao e arrumada de novo.

const LINHAS = 6;
const ITENS = 8;

const painel = signal<string>("oculto");

function alternar(): void {
  painel.set(painel.get() === "oculto" ? "painel" : "oculto");
}

function repetir(className: string, quantidade: number): UINode[] {
  const nos: UINode[] = [];
  for (let i = 0; i < quantidade; i = i + 1) nos.push(<div className={className} />);
  return nos;
}

describeScene("DisplayToggleShowHideCost", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 360, height: 640, density: 1 },
    backend: "software-reference",
    inset: 0,
    renderMode: "incremental",
  });

  scene.css(`
    #tela { width: 360px; height: 640px; display: flex; flex-direction: column; gap: 12px; padding: 16px; box-sizing: border-box; background-color: #f1f0ee; overflow: hidden; }
    #alternar { flex-shrink: 0; height: 56px; border-radius: 8px; background-color: #111111; }
    .oculto { display: none; }
    .painel { flex-shrink: 0; display: flex; flex-direction: column; gap: 8px; background-color: #ffffff; border-radius: 8px; }
    .linha { flex-shrink: 0; height: 32px; border-radius: 4px; background-color: #e7e5e4; }
    #lista { flex-shrink: 0; display: flex; flex-direction: column; gap: 8px; }
    .item { flex-shrink: 0; height: 44px; border-radius: 8px; background-color: #ffffff; }
  `);

  scene.root(() => (
    <div id="tela">
      <button id="alternar" onClick={alternar} />
      <div id="painel" className={painel}>{repetir("linha", LINHAS)}</div>
      <div id="lista">{repetir("item", ITENS)}</div>
    </div>
  ));

  // Um no display:none nao gera caixa e nao e consultavel por seletor. A prova de
  // que o painel saiu do fluxo e a posicao da lista.
  scene.expectLayout("#lista").toMatchBox({ x: 16, y: 84, width: 328, height: 408 });
  scene.expectPerformance().toRespect({ drawCalls: 14 });

  scene.action("abrir", action => {
    action.click("#alternar");
    action.expectDispatch().toMatch({ handled: true, handler: "onClick", target: "#alternar" });
    action.expectTransaction().toMatch({
      contentRevisionDelta: 1,
    });
    // 6 linhas de 32 + 5 gaps de 8 = 232, mais o gap de 12 da coluna.
    action.expectLayout("#lista").toMatchBox({ x: 16, y: 328, width: 328, height: 408 });
    action.expectPerformance().toRespect({ drawCalls: 20 });
    action.expectFrame().toMatch({ parity: true });
    action.expectWorkToRespect({ written: 1 + LINHAS, arranged: 2 + LINHAS });
  });

  scene.action("fechar", action => {
    action.click("#alternar");
    action.expectDispatch().toMatch({ handled: true, handler: "onClick", target: "#alternar" });
    action.expectTransaction().toMatch({
      contentRevisionDelta: 1,
    });
    action.expectLayout("#lista").toMatchBox({ x: 16, y: 84, width: 328, height: 408 });
    action.expectPerformance().toRespect({ drawCalls: 14 });
    action.expectFrame().toMatch({ parity: true });
    action.expectWorkToRespect({ written: 1 + LINHAS, arranged: 1 });
  });
});

console.log("TS_NATIVE_UI_DISPLAY_TOGGLE_SHOW_HIDE_COST_DONE");
