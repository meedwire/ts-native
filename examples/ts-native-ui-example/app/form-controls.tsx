import { push, signal, type UICheckedEvent, type UINode } from "@meedwire/ts-native-ui";

function goBackFromFormControls(): void { push("/"); }

// CONTROLES DE FORMULARIO. `onChange` recebe `event.target.checked` (o valor NOVO); radios com o mesmo `name`
// sao exclusivos; `<label>` encaminha o clique ao controle; `disabled` ignora o toque; `appearance: none` entrega a
// caixa ao CSS do app.
const newsletter = signal<boolean>(true);
const plan = signal<string>("pro");
const lastEvent = signal<string>("nenhum evento ainda");

function onNewsletterChange(event: UICheckedEvent): void {
  newsletter.set(event.target.checked);
  lastEvent.set("newsletter: " + (event.target.checked ? "marcado" : "desmarcado"));
}

function onPlanChange(event: UICheckedEvent): void {
  plan.set(event.target.value);
  lastEvent.set("plano: " + event.target.value);
}

function onTermsChange(event: UICheckedEvent): void {
  lastEvent.set("termos: " + (event.target.checked ? "aceitos" : "recusados"));
}

export default function FormControlsPage(): UINode {
  return (
    <section id="scene-form-controls" className="scene-panel">
      <div className="back-button" onClick={goBackFromFormControls}>Back</div>
      <h2 className="scene-title">Form Controls</h2>
      <div id="fc-body">
        <div className="fc-group">
          <div className="fc-title">Checkbox (controlado por signal)</div>
          <label className="fc-row" htmlFor="fc-newsletter">
            <input id="fc-newsletter" type="checkbox" checked={newsletter} onChange={onNewsletterChange} />
            <span className="fc-text">Receber novidades</span>
          </label>
          <label className="fc-row">
            <input id="fc-terms" type="checkbox" defaultChecked={false} onChange={onTermsChange} />
            <span className="fc-text">Aceito os termos (nao controlado)</span>
          </label>
        </div>
        <div className="fc-group">
          <div className="fc-title">Radio (grupo por name)</div>
          <label className="fc-row">
            <input id="fc-plan-basic" type="radio" name="plan" value="basic" onChange={onPlanChange} />
            <span className="fc-text">Basico</span>
          </label>
          <label className="fc-row">
            <input id="fc-plan-pro" type="radio" name="plan" value="pro" defaultChecked={true} onChange={onPlanChange} />
            <span className="fc-text">Pro</span>
          </label>
        </div>
        <div className="fc-group">
          <div className="fc-title">Desabilitados</div>
          <label className="fc-row">
            <input id="fc-off" type="checkbox" disabled={true} />
            <span className="fc-text">Checkbox desabilitado</span>
          </label>
          <label className="fc-row">
            <input id="fc-off-on" type="radio" name="off" disabled={true} defaultChecked={true} />
            <span className="fc-text">Radio desabilitado marcado</span>
          </label>
        </div>
        <div className="fc-group">
          <div className="fc-title">Estilizado (appearance: none) e accent-color</div>
          <label className="fc-row">
            <input id="fc-styled" className="fc-box" type="checkbox" defaultChecked={true} />
            <span className="fc-text">Caixa do app</span>
          </label>
          <label className="fc-row">
            <input id="fc-accent" className="fc-accent" type="checkbox" defaultChecked={true} />
            <span className="fc-text">accent-color verde</span>
          </label>
        </div>
        <div className="todo-note">{lastEvent.get()}</div>
      </div>
    </section>
  );
}
