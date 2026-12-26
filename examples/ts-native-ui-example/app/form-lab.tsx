import { push, signal, type UICheckedEvent, type UIPointerEvent, type UINode } from "@meedwire/ts-native-ui";

// FORMULARIO DE VERDADE: o erro aparece enquanto se escreve, o botao so libera quando tudo esta certo, um campo abre outros, o app corrige o
// que foi escrito e limpa tudo depois de enviar.
const name = signal<string>("");
const email = signal<string>("");
const phone = signal<string>("");
const delivery = signal<boolean>(false);
const street = signal<string>("");
const pay = signal<string>("pix");
const sent = signal<string[]>([]);

export function resetFormLab(): void {
  clear();
  sent.set([]);
}
function clear(): void {
  name.set("");
  email.set("");
  phone.set("");
  delivery.set(false);
  street.set("");
  pay.set("pix");
}
// So os numeros, com um espaco depois do quinto.
function digits(text: string): string {
  let out = "";
  for (const c of text) if (c >= "0" && c <= "9" && out.length < 10) out += (out.length === 5 ? " " : "") + c;
  return out;
}
function wrong(): string[] {
  const out: string[] = [];
  if (name.get().length < 3) out.push("Escreva o nome");
  if (!email.get().includes("@")) out.push("O e-mail precisa de @");
  if (delivery.get() && street.get() === "") out.push("Falta a rua da entrega");
  return out;
}

function Field(props: { id: string; label: string; value: string; hint: string; error?: string; onInput: (event: UIPointerEvent) => void }): UINode {
  return (
    <div className="form-field">
      <label className="lab-text" htmlFor={props.id}>{props.label}</label>
      <input id={props.id} type="text" className={props.error === undefined ? "form-input" : "form-input form-wrong"} placeholder={props.hint} value={props.value} onInput={props.onInput} />
      {props.error === undefined ? null : <div className="form-error">{props.error}</div>}
    </div>
  );
}
function Choice(props: { value: string; text: string }): UINode {
  return (
    <label className="form-choice">
      <input type="radio" name="form-pay" value={props.value} checked={pay.get() === props.value} onChange={(event: UICheckedEvent) => pay.set(event.target.value)} />
      <span className="lab-text">{props.text}</span>
    </label>
  );
}

export default function FormLabPage(): UINode {
  const problems = wrong();
  return (
    <section id="scene-form-lab" className="scene-panel">
      <div className="lab-bar">
        <h2 className="scene-title lab-bar-title">Form Lab</h2>
        <button className="lab-button" onClick={() => push("/")}>Back</button>
      </div>
      <Field id="form-name" label="Nome" value={name.get()} hint="Como te chamam" error={name.get() !== "" && name.get().length < 3 ? "Muito curto" : undefined} onInput={(event) => name.set(event.value ?? "")} />
      <Field id="form-email" label="E-mail" value={email.get()} hint="voce@exemplo.com" error={email.get() !== "" && !email.get().includes("@") ? "Falta o @" : undefined} onInput={(event) => email.set(event.value ?? "")} />
      <Field id="form-phone" label="Telefone" value={phone.get()} hint="99999 9999" onInput={(event) => phone.set(digits(event.value ?? ""))} />
      <label className="form-choice">
        <input id="form-delivery" type="checkbox" checked={delivery.get()} onChange={(event: UICheckedEvent) => delivery.set(event.target.checked)} />
        <span className="lab-text">Entregar em casa</span>
      </label>
      {delivery.get() ? (
        <div className="form-more">
          <Field id="form-street" label="Rua" value={street.get()} hint="Rua e numero" onInput={(event) => street.set(event.value ?? "")} />
          <input id="form-note" type="text" className="form-input" placeholder="Ponto de referencia" />
        </div>
      ) : null}
      <div className="lab-buttons">
        <Choice value="pix" text="Pix" />
        <Choice value="card" text="Cartao" />
        <Choice value="cash" text="Dinheiro" />
      </div>
      {pay.get() === "cash" ? <div className="lab-note">O troco vai com o entregador</div> : null}
      {problems.length > 0 ? <div className="form-problems">{problems.map((text) => <div key={text} className="form-error">{text}</div>)}</div> : null}
      <button id="form-send" className="lab-button form-send" disabled={problems.length > 0} onClick={() => { sent.update((all) => [...all, name.get() + " / " + pay.get()].slice(-4)); clear(); }}>Enviar</button>
      {sent.get().map((text, i) => <div key={i} className="lab-line"><span className="lab-text">{text}</span></div>)}
    </section>
  );
}
