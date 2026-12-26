import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromStackingPaintOrder(): void { push("/"); }

// Ordem de pintura do Apendice E (CSS 2.1): z negativo atras do fluxo; `relative` acima do irmao em fluxo seguinte;
// absoluto de pai estatico no contexto do ancestral; contexto por z-index/opacity. Sem texto: so cor e geometria.
export default function StackingPaintOrderPage(): UINode {
  return (
    <section id="scene-stacking-paint-order" className="scene-panel">
      <div className="back-button" onClick={goBackFromStackingPaintOrder}>Back</div>
      <div className="sp-ctx">
        <div className="sp-neg" />
        <div className="sp-flow" />
      </div>
      <div className="sp-row">
        <div className="sp-rel" />
        <div className="sp-later" />
      </div>
      <div className="sp-row">
        <div className="sp-static" />
        <div className="sp-after" />
        <div className="sp-abs" />
      </div>
      <div className="sp-row">
        <div className="sp-opacity" />
        <div className="sp-later" />
      </div>
    </section>
  );
}
