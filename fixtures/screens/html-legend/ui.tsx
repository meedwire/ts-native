import type { UINode } from "@meedwire/ts-native-ui";
import "./app.css";
// A <legend> on the top border of its <fieldset>. Compared with Chrome by `bun run test:ui-chrome html-legend`.
export default function App(): UINode {
  return <div className="page">
    <fieldset id="plain"><legend id="plain-legend">Endereco</legend><div id="plain-in">conteudo</div></fieldset>
    <fieldset id="thick" className="thick"><legend id="thick-legend" className="tiny">pequena</legend><div id="thick-in">x</div></fieldset>
    <fieldset id="big" className="big"><legend id="big-legend" className="huge">Grande</legend><div id="big-in">x</div></fieldset>
    <fieldset id="center" className="center"><legend id="center-legend">centro</legend><div>x</div></fieldset>
    <fieldset id="auto"><legend id="auto-legend" className="auto">auto</legend><div>x</div></fieldset>
    <div><fieldset id="row" className="row"><legend id="row-legend">flex</legend><div id="one">um</div><div id="two">dois</div></fieldset></div>
    <fieldset id="wrap" className="wrap"><legend id="wrap-legend">uma legenda bem comprida aqui</legend><div>x</div></fieldset>
    <fieldset id="tint" className="tint"><legend id="tint-legend">fundo</legend><div>x</div></fieldset>
  </div>;
}
