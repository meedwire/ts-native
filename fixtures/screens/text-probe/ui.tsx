import { type UINode } from "@meedwire/ts-native-ui";
import "./app.css";

// Determinism probe: long paragraphs at explicit widths so boxWidth is
// deterministic. white-space:normal forces the wrapping (advanced) path.
// Colors c1..c6 tag each (string @ width) so lines can be grouped in the dump.
//   c1: S1 @250  c2: S1 @400  c3: S2 @250  c4: S2 @400  c5: S3 @250  c6: S3 @400
const S1 = "Fernanda, conforme acordado, segue a minuta revisada do contrato Q3 2026.";
const S2 = "A clausula 7.2 precisa de ajuste. A redacao atual pode gerar ambiguidade em caso de rescisao antecipada.";
const S3 = "The quick brown fox jumps over the lazy dog near the riverbank at noon.";

export default function App(): UINode {
  return (
    <div id="probe-root">
      <div className="p w250 c1">{S1}</div>
      <div className="p w400 c2">{S1}</div>
      <div className="p w250 c3">{S2}</div>
      <div className="p w400 c4">{S2}</div>
      <div className="p w250 c5">{S3}</div>
      <div className="p w400 c6">{S3}</div>
      <div className="lent">
        <span className="quicksand">⌘ S</span>
        <span className="quicksand bold">Salvar ⌘S ✓</span>
        <div className="quicksand narrow">Uma linha, depois outra com ⌘ e ★, e a última sem nada</div>
        <div className="quicksand narrow">Uma linha, <b>depois outra ⌘ e ★</b>, e a última sem nada</div>
        <div className="baloo">⋮ ☰ Baloo ✕</div>
        <div className="baloo solid">⋮ ☰ Baloo ✕</div>
      </div>
    </div>
  );
}
