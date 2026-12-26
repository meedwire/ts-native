import { push, signal, type UINode } from "@meedwire/ts-native-ui";
import { ntuiInputGetValue } from "@meedwire/ts-native-ui-engine";

// Tela 1: formulario. Estado em signals de modulo; o valor do campo sai do modelo de edicao (`ntuiInputGetValue`).
const nome = signal<string>("");
const email = signal<string>("");
const aceito = signal<boolean>(false);
const plano = signal<string>("basico");
const enviado = signal<string>("");

function nomeValido(): boolean {
  return nome.get().length >= 3;
}

function emailValido(): boolean {
  const value = email.get();
  return value.indexOf("@") > 0 && value.indexOf(".") > value.indexOf("@");
}

function formValido(): boolean {
  return nomeValido() && emailValido() && aceito.get();
}

function lerNome(): void {
  nome.set(ntuiInputGetValue("#f-nome"));
}

function lerEmail(): void {
  email.set(ntuiInputGetValue("#f-email"));
}

function alternarAceito(): void {
  aceito.set(!aceito.get());
}

function escolherBasico(): void {
  plano.set("basico");
}

function escolherPro(): void {
  plano.set("pro");
}

// ACHADO 2 (.cache/coord/repro-ui-ref-2.tsx): `<button disabled={!formValido()}>` nao compila (UIBaseAttributes nao tem `disabled`);
// o botao fica "off" por classe e `enviar()` recusa o toque.
function enviar(): void {
  if (!formValido()) return;
  enviado.set(nome.get());
  push("/form/ok");
}

// ACHADO 3 (.cache/coord/repro-ui-ref-3.tsx): `{sinal.get() ? <div/> : null}` nao compila ("Unresolved identifier: div");
// o ramo vira componente (precedente: ts_native_ui_web_reactivity_component_body_signal.tsx). O resto do app escreve o JSX direto.
function NomeErro(): UINode {
  return <div id="f-nome-erro" className="error">Informe ao menos 3 letras</div>;
}

function EmailErro(): UINode {
  return <div id="f-email-erro" className="error">E-mail invalido</div>;
}

export function FormScreen(): UINode {
  return (
    <div id="form-screen" className="screen">
      <h1 className="title">Cadastro</h1>
      <div className="field">
        <label className="label" htmlFor="f-nome">Nome</label>
        <input id="f-nome" className="input" placeholder="Seu nome" onInput={lerNome} />
        {nome.get().length > 0 && !nomeValido() ? <NomeErro /> : null}
      </div>
      <div className="field">
        <label className="label" htmlFor="f-email">E-mail</label>
        <input id="f-email" className={email.get().length > 0 && !emailValido() ? "input invalid" : "input"} type="email" placeholder="voce@exemplo.com" onInput={lerEmail} />
        {email.get().length > 0 && !emailValido() ? <EmailErro /> : null}
      </div>
      <div className="row">
        <input id="f-aceito" className="check" type="checkbox" checked={aceito.get()} onChange={alternarAceito} />
        <label htmlFor="f-aceito">Aceito os termos</label>
      </div>
      <div className="row">
        <input id="f-basico" className="check" type="radio" name="plano" checked={plano.get() === "basico"} onChange={escolherBasico} />
        <label htmlFor="f-basico">Plano basico</label>
        <input id="f-pro" className="check" type="radio" name="plano" checked={plano.get() === "pro"} onChange={escolherPro} />
        <label htmlFor="f-pro">Plano pro</label>
      </div>
      <button id="f-enviar" className={formValido() ? "btn" : "btn off"} onClick={enviar}>Enviar</button>
    </div>
  );
}

export function FormDoneScreen(): UINode {
  return (
    <div id="form-done" className="screen">
      <h1 className="title">Pronto</h1>
      <div id="f-ok" className="done">Cadastro enviado para {enviado.get()} ({plano.get()})</div>
    </div>
  );
}
