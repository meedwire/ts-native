import { push, signal, type UINode, type UIPointerEvent } from "@meedwire/ts-native-ui";

function goBackFromInputTextFields(): void { push("/"); }

const emailValue = signal<string>("");
const emailCommitted = signal<string>("");

function onEmailInput(event: UIPointerEvent): void { emailValue.set(event.value ?? ""); }
function onEmailChange(event: UIPointerEvent): void { emailCommitted.set(event.value ?? ""); }

export default function InputTextFieldsPage(): UINode {
  return (
    <section id="scene-input-text-fields" className="scene-panel">
      <div className="back-button" onClick={goBackFromInputTextFields}>Back</div>
      <h2 className="scene-title">Input Text Fields</h2>
    <>
      <div className="field">
        <div className="field-label">Email</div>
        <input
          id="email-input"
          className="input-control"
          placeholder="voce@exemplo.com"
          maxLength={40}
          onInput={onEmailInput}
          onChange={onEmailChange}
        />
      </div>
      <div className="field">
        <div className="field-label">onInput (a cada tecla)</div>
        <div className="todo-note">{emailValue.get()}</div>
      </div>
      <div className="field">
        <div className="field-label">onChange (so ao sair do campo)</div>
        <div className="todo-note">{emailCommitted.get()}</div>
      </div>
      <div className="field password">
        <div className="field-label">Password (type=password)</div>
        <input
          id="password-input"
          className="input-control input-control-password"
          type="password"
          placeholder="sua senha"
        />
      </div>
      <div className="field">
        <div className="field-label">Somente leitura</div>
        <input id="readonly-input" className="input-control" readOnly={true} value="nao editavel" />
      </div>
      <div className="todo-note">
        Tab anda entre campos, clicar poe o cursor onde voce apontou,
        Option/Ctrl+Seta anda por palavra e Cmd+Z desfaz a rajada inteira.
      </div>
    </>
    </section>
  );
}
