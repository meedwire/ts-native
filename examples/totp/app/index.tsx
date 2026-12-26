import "native:string";
import { setTimeout } from "native:timers";
import { effect, isAppVisible, signal, type UINode, type UIPointerEvent } from "@meedwire/ts-native-ui";
import { push } from "@meedwire/ts-native-ui/router";
import { found, groupsOf, type Account } from "../src/accounts.ts";
import { isEnding, seconds, turnStart } from "../src/clock.ts";
import { keyboardAtHand } from "../src/keyboard.ts";
import { group, search } from "../src/looking.ts";
import { Chip, Icon } from "../src/parts.tsx";
import { codeAt, secondsLeft, spaced } from "../src/totp.ts";
import { accounts, here } from "../src/vault.ts";

// The account whose code was just copied, and how many copies there were: an older one does not end the notice of a newer one.
const copied = signal("");
let copies = 0;

effect(() => { if (!isAppVisible()) copied.set(""); });

function copy(account: Account): void {
  const code = codeAt(account, Math.floor(here().now() / 1000)), mine = ++copies;
  if (code === undefined) return;
  here().copy(code);
  copied.set(account.id);
  setTimeout(() => { if (mine === copies) copied.set(""); }, 1500);
}
function initial(account: Account): string {
  for (const letter of account.issuer) return letter.toUpperCase();
  return "?";
}

function Left(props: { period: number }): UINode {
  const left = secondsLeft(props.period, seconds()), urgent = left <= 5 ? " urgent" : "";
  return (
    <div className="left">
      <div className={"left-number" + urgent}>{left <= 10 ? left + "s" : ""}</div>
      <div className="left-track"><div className={"left-fill" + urgent} style={{ width: Math.round(left * 100 / props.period) + "%" }}></div></div>
    </div>
  );
}
function Code(props: { account: Account }): UINode {
  const { account } = props, code = codeAt(account, turnStart(account.period));
  if (copied.get() === account.id) return <div className="code code-copied">Copiado</div>;
  if (code === undefined) return <div className="code code-wrong">Chave inválida</div>;
  return <div className={isEnding(account.period) ? "code urgent" : "code"}>{spaced(code)}</div>;
}
function Card(props: { account: Account; at: number; first: boolean }): UINode {
  const { account } = props;
  return (
    <div className={props.first ? "card card-first" : "card"}>
      <button className="card-main" onClick={() => copy(account)}>
        <div className={"avatar tone-" + (account.issuer.length % 5)}>{initial(account)}</div>
        <div className="who">
          <div className="issuer">{account.issuer}</div>
          {account.name === "" ? null : <div className="name">{account.name}</div>}
        </div>
        <div className="now">
          <Code account={account} />
          <Left period={account.period} />
        </div>
      </button>
      <button id={"edit-" + props.at} className="more" onClick={() => push("/edit/" + account.id)}><Icon path="M10 5 L10 5.01 M10 10 L10 10.01 M10 15 L10 15.01" /></button>
    </div>
  );
}

export default function ListScreen(): UINode {
  const all = accounts(), groups = groupsOf(all), chosen = groups.includes(group.get()) ? group.get() : "", shown = found(all, search.get(), chosen);
  return (
    <>
      <div className="bar">
        <button id="settings" className="round" onClick={() => push("/settings")}><Icon path="M3 6 L17 6 M3 10 L17 10 M3 14 L17 14" /></button>
        <div className="bar-title">Autenticador</div>
        <button id="add" className="round" onClick={() => push("/add")}><Icon path="M10 4 L10 16 M4 10 L16 10" /></button>
      </div>
      {all.length === 0 ? (
        <div className="empty">
          <div className="empty-title">Nenhuma conta ainda</div>
          <div className="note">{here().before === undefined ? "Adicione a primeira conta." : "Adicione a primeira conta, ou traga as do aplicativo anterior pelo menu."}</div>
          <button id="add-first" className="action" onClick={() => push("/add")}>Adicionar conta</button>
        </div>
      ) : (
        <>
          <div className="search">
            <Icon path="M9 4 A5 5 0 1 0 9 14 A5 5 0 1 0 9 4 M13 13 L16 16" />
            <input id="search" className="search-input" type="search" placeholder="Buscar contas..." autoFocus={keyboardAtHand} value={search.get()}
              onInput={(event: UIPointerEvent) => search.set(event.value ?? "")} onSubmit={() => { const first = shown[0]; if (first !== undefined) copy(first); }} />
          </div>
          {groups.length === 0 ? null : (
            <div className="groups">
              <Chip id="group-all" text="Todos" on={chosen === ""} onChoose={() => group.set("")} />
              {groups.map((name) => <Chip key={name} id={"group-" + name} text={name} on={chosen === name} onChoose={() => group.set(name)} />)}
            </div>
          )}
          <div id="list" className="list">
            {shown.map((account, at) => <Card key={account.id} account={account} at={at} first={at === 0 && search.get() !== ""} />)}
            {shown.length === 0 ? <div className="note nothing">Nenhuma conta encontrada</div> : null}
          </div>
        </>
      )}
    </>
  );
}
