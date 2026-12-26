import { signal, type UIPointerEvent, type UINode } from "@meedwire/ts-native-ui";

// Tela 3: abas que trocam o conteudo e dialogo por cima com fundo escurecido (fecha por botao e por toque fora).
const aba = signal<number>(0);
const aberto = signal<boolean>(false);

function abrir(): void {
  aberto.set(true);
}

function fecharDialogo(): void {
  aberto.set(false);
}

function toqueFora(event: UIPointerEvent): void {
  if (event.target === event.currentTarget) aberto.set(false);
}

// ACHADO 3 (.cache/coord/repro-ui-ref-3.tsx): o ramo de um ternario reativo com elemento intrinseco nao compila; cada ramo vira componente.
function TabResumo(): UINode {
  return <div>Conteudo do resumo</div>;
}

function TabDetalhes(): UINode {
  return <div>Conteudo dos detalhes, com mais texto para ocupar duas linhas dentro do painel da aba</div>;
}

function TabHistorico(): UINode {
  return <div>Conteudo do historico</div>;
}

function Dialogo(): UINode {
  return (
    <div id="overlay" className="overlay" onClick={toqueFora}>
      <div id="dialog" className="dialog">
        <div className="item-title">Confirmar</div>
        <div>Deseja continuar com a operacao?</div>
        <div id="dialog-close" className="btn" onClick={fecharDialogo}>Fechar</div>
      </div>
    </div>
  );
}

export function ModalScreen(): UINode {
  return (
    <div id="modal-screen" className="screen">
      <h1 className="title">Abas e dialogo</h1>
      <div className="tabs">
        <div id="tab-0" className={aba.get() === 0 ? "tab active" : "tab"} onClick={() => aba.set(0)}>Resumo</div>
        <div id="tab-1" className={aba.get() === 1 ? "tab active" : "tab"} onClick={() => aba.set(1)}>Detalhes</div>
        <div id="tab-2" className={aba.get() === 2 ? "tab active" : "tab"} onClick={() => aba.set(2)}>Historico</div>
      </div>
      <div id="tab-panel" className="tab-panel">
        {aba.get() === 0 ? <TabResumo /> : null}
        {aba.get() === 1 ? <TabDetalhes /> : null}
        {aba.get() === 2 ? <TabHistorico /> : null}
      </div>
      <div id="open-dialog" className="btn" onClick={abrir}>Abrir dialogo</div>
      {aberto.get() ? <Dialogo /> : null}
    </div>
  );
}
