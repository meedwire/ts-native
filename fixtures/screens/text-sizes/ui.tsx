import { type UINode } from "@meedwire/ts-native-ui";
import "./app.css";

const SIZES = ["s12", "s14", "s16", "s21", "s28", "s42"];

export default function App(): UINode {
  return (
    <div id="page">
      {SIZES.map((size) => <div className={size}>Pedido 0123456789 às 20:35</div>)}
      <div className="s42 bold dark">R$ 1.284,90 à vista</div>
      <div className="s64">0 toques Rg@</div>
      <div className="s120 bold">0369 ço</div>
    </div>
  );
}
