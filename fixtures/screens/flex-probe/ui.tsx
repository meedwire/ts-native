import { type UINode } from "@meedwire/ts-native-ui";
import "./app.css";
// Same long text in a flex:1 child: P = plain row, S = row inside overflow:auto.
// Correct engine: both fill ~600px → text stays on 1 line in both.
const TXT = "Linha longa o suficiente para caber em 600px sem quebrar mas que quebraria se a coluna colapsasse para a largura do conteudo intrinseco.";
export default function App(): UINode {
  return (
    <div id="root">
      <div className="row"><div className="fill p"><div className="t">{TXT}</div></div></div>
      <div className="scroll"><div className="row"><div className="fill s"><div className="t">{TXT}</div></div></div></div>
    </div>
  );
}
