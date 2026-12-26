import { Link, signal, type UINode } from "@meedwire/ts-native-ui";

// Tela 2: lista longa (300 itens gerados), toque abre o detalhe SOBRE a lista (a lista continua montada e rolada).
interface Contato {
  id: number;
  titulo: string;
  subtitulo: string;
  novo: boolean;
}

const SOBRENOMES = ["Silva", "Souza", "Lima", "Costa", "Alves", "Rocha", "Dias"];
const selecionado = signal<number>(-1);

function pad(n: number): string {
  return n < 10 ? "00" + n : n < 100 ? "0" + n : "" + n;
}

function gerar(total: number): Contato[] {
  const out: Contato[] = [];
  for (let i = 1; i <= total; i += 1) {
    out.push({ id: i, titulo: "Contato " + pad(i), subtitulo: "Fulano " + SOBRENOMES[i % SOBRENOMES.length], novo: i % 7 === 0 });
  }
  return out;
}

const contatos = gerar(300);

interface ListProps {
  total: number;
}

function fechar(): void {
  selecionado.set(-1);
}

// ACHADO 3 (.cache/coord/repro-ui-ref-3.tsx): o ramo de um ternario reativo com elemento intrinseco nao compila; vira componente.
function ListDetail(): UINode {
  return (
    <div id="detail" className="detail">
      <div id="detail-back" className="btn" onClick={fechar}>Voltar</div>
      <div className="detail-card">
        <div id="detail-title" className="item-title">Contato {pad(selecionado.get())}</div>
        <div className="item-sub">Detalhes do contato selecionado</div>
      </div>
    </div>
  );
}

export function ListScreen(props: ListProps): UINode {
  return (
    <div id="list-screen" className="screen">
      <div className="contacts-heading">
        <h1 className="title">Contatos</h1>
        <Link id="list-variants" className="contacts-variants" href="/lista-alturas">Mais listas</Link>
      </div>
      <div id="list" className="list">
        {contatos.slice(0, props.total).map((c) => (
          <div id={"item-" + c.id} className="item" onClick={() => selecionado.set(c.id)}>
            <div className="avatar">{c.titulo.charAt(9)}</div>
            <div className="item-body">
              <div className="item-title">{c.titulo}</div>
              <div className="item-sub">{c.subtitulo}</div>
            </div>
            {c.novo ? <div className="badge">novo</div> : null}
          </div>
        ))}
      </div>
      {selecionado.get() >= 0 ? <ListDetail /> : null}
    </div>
  );
}
