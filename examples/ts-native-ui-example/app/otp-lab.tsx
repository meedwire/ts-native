import "native:string";
import { Date } from "native:date";
import { setTimeout } from "native:timers";
import { Secret, TOTP } from "@meedwire/otpauth";
import { effect, getRouterState, push, signal, type UINode, type UIPointerEvent } from "@meedwire/ts-native-ui";

// UM PACOTE DO NPM NO APP: `otpauth`, com a mesma API. O segredo e o de teste da RFC 6238, publico: esta conta nao e de ninguem.
const PERIOD = 30;
const account = new TOTP({ issuer: "ts-native", label: "exemplo", algorithm: "SHA1", digits: 6, period: PERIOD, secret: Secret.fromUTF8("12345678901234567890") });
const now = signal<number>(0);
const typed = signal<string>("");
let ticking = false;

export function resetOtpLab(): void {
  typed.set("");
}
// Once a second while the page is open.
function tick(): void {
  ticking = getRouterState().pathname === "/otp-lab";
  if (!ticking) return;
  now.set(Math.floor(Date.now() / 1000));
  setTimeout(tick, 1000 - Date.now() % 1000);
}
function grouped(code: string): string { return code.slice(0, 3) + " " + code.slice(3); }
function verdict(): string {
  const token = typed.get();
  if (token.length < 6) return "Digite o código para conferir";
  const delta = account.validate({ token, timestamp: now.get() * 1000, window: 1 });
  if (delta === null) return "Código errado";
  return delta === 0 ? "Código certo" : "Código certo, do período vizinho";
}

export default function OtpLabPage(): UINode {
  effect(() => { if (!ticking) tick(); });
  const left = PERIOD - now.get() % PERIOD, timestamp = now.get() * 1000;
  return (
    <section id="scene-otp-lab" className="scene-panel">
      <div className="lab-bar">
        <h2 className="scene-title lab-bar-title">OTP Lab</h2>
        <button className="lab-button" onClick={() => push("/")}>Back</button>
      </div>
      <div className="otp-card">
        <div className="lab-text">{account.issuer + " (" + account.label + ")"}</div>
        <div id="otp-code" className="otp-code">{grouped(account.generate({ timestamp }))}</div>
        <div className="otp-track"><div className={left <= 5 ? "otp-left otp-ending" : "otp-left"} style={{ width: `${left / PERIOD * 100}%` }}></div></div>
        <div className="lab-text">{"Troca em " + left + " s. Depois: " + grouped(account.generate({ timestamp: timestamp + PERIOD * 1000 }))}</div>
      </div>
      <input id="otp-typed" type="text" className="form-input" placeholder="000000" maxLength={6} value={typed.get()} onInput={(event: UIPointerEvent) => typed.set(event.value ?? "")} />
      <div id="otp-verdict" className="lab-note">{verdict()}</div>
      <div className="lab-text otp-address">{account.toString()}</div>
    </section>
  );
}
