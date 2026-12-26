import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromInlineFlow(): void { push("/"); }

// Contexto de formatacao inline (CSS 2.1 9.4.2/10.8): texto e span dividem as linhas, inline-block de alturas diferentes
// alinham na baseline, vertical-align desloca a caixa e o span que quebra de linha tem uma caixa por linha.
export default function InlineFlowPage(): UINode {
  return (
    <section id="scene-inline-flow" className="scene-panel">
      <div className="back-button" onClick={goBackFromInlineFlow}>Back</div>
      <div className="if-box">
        Texto antes <span className="if-red">span vermelho</span> e depois <span className="if-blue">span azul</span> no fim.
      </div>
      <div className="if-box if-narrow">
        Um paragrafo estreito com <span className="if-red">um span que quebra de linha</span> no meio do texto corrido.
      </div>
      <div className="if-box">
        a<span className="if-chip if-tall" />b<span className="if-chip if-short" />c<span className="if-chip if-text">xy</span>d
      </div>
      <div className="if-box">
        base <span className="if-sup">sup</span> <span className="if-sub">sub</span> <span className="if-top" /> fim
      </div>
      <div className="if-box if-center">
        centro <span className="if-green">verde</span> centro
      </div>
    </section>
  );
}
