import type { UINode } from "@meedwire/ts-native-ui";
import { here, openVault, whyClosed } from "../src/vault.ts";

function Closed(props: { why: string }): UINode {
  return (
    <div className="empty">
      <div className="empty-title">Não foi possível abrir as contas</div>
      <div id="why" className="note">{props.why}</div>
      <button id="again" className="action" onClick={() => openVault(here())}>Tentar de novo</button>
      <button id="quit" className="action action-quiet" onClick={() => here().quit()}>Sair</button>
    </div>
  );
}
export default function Layout(props: { children: UINode }): UINode {
  const why = whyClosed();
  return <div className="app">{why === "" ? props.children : <Closed why={why} />}</div>;
}
