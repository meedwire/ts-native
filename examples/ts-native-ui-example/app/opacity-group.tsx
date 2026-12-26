import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromOpacityGroup(): void { push("/"); }

// `opacity` compoe o GRUPO e depois aplica o alfa (CSS Color 4 / Compositing 1): o filho opaco azul sobre o fundo
// vermelho de um pai com opacity:.5 mostra 50% de azul sobre o BRANCO, nao sobre o vermelho. Alfa por primitiva
// erra aqui, e esta pagina acusa.
export default function OpacityGroupPage(): UINode {
  return (
    <section id="scene-opacity-group" className="scene-panel">
      <div className="back-button" onClick={goBackFromOpacityGroup}>Back</div>
      <div className="og-group">
        <div className="og-child" />
      </div>
    </section>
  );
}
