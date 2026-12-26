import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromRoundedClip(): void { push("/"); }

// `overflow: hidden` com `border-radius` recorta os filhos pela CURVA da caixa de preenchimento, canto a canto (CSS Overflow 3
// + Backgrounds 3 5.3). Cartao com raios iguais e borda (o recorte e o raio de dentro), cartao com raios por canto, e um
// recorte dentro de outro; os filhos sao caixas coloridas e texto que passam do cartao.
export default function RoundedClipPage(): UINode {
  return (
    <section id="scene-rounded-clip" className="scene-panel">
      <div className="back-button" onClick={goBackFromRoundedClip}>Back</div>
      <div className="rc-card">
        <div className="rc-red" />
        <div className="rc-blue" />
      </div>
      <div className="rc-corners">
        <div className="rc-red" />
        <div className="rc-green">Clipped text on a curve</div>
      </div>
      <div className="rc-outer">
        <div className="rc-inner">
          <div className="rc-red" />
        </div>
      </div>
    </section>
  );
}
