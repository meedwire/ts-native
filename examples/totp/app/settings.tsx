import type { UINode } from "@meedwire/ts-native-ui";
import { held, problem } from "../src/held.ts";
import { BackBar, Problem } from "../src/parts.tsx";
import { accounts, bringBefore, here } from "../src/vault.ts";
import { showAll } from "../src/looking.ts";

const result = held("");

function counted(many: number): string { return many === 1 ? "1 conta" : many + " contas"; }
function bring(): void {
  const { brought, problem: wrong } = bringBefore();
  if (brought > 0) showAll();
  problem.set(wrong);
  result.set(wrong !== "" ? "" : brought === 0 ? "Todas as contas já estão aqui" : counted(brought) + (brought === 1 ? " trazida e conferida" : " trazidas e conferidas"));
}

export default function SettingsScreen(): UINode {
  return (
    <>
      <BackBar title="Ajustes" />
      <div className="page">
        {here().before === undefined ? null : <div className="panel">
          <div className="label">APLICATIVO ANTERIOR</div>
          <div className="note">Copia as contas do aplicativo que você usava antes. Ele continua como está.</div>
          <button id="bring" className="action" onClick={bring}>Trazer contas</button>
          {result.get() === "" ? null : <div id="brought" className="good">{result}</div>}
          <Problem />
        </div>}
        <div className="panel">
          <div className="label">SOBRE</div>
          <div className="note">{counted(accounts().length)} {accounts().length === 1 ? "guardada" : "guardadas"} com criptografia neste aparelho. Nada é enviado para lugar nenhum.</div>
        </div>
        <button id="quit" className="action action-quiet" onClick={() => here().quit()}>Sair</button>
      </div>
    </>
  );
}
