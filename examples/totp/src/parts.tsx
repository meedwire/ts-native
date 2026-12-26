import type { Signal, UIChildren, UINode, UIPointerEvent } from "@meedwire/ts-native-ui";
import { back } from "@meedwire/ts-native-ui/router";
import { problem } from "./held.ts";

// Every icon is a line on a square of 20.
export function Icon(props: { path: string }): UINode {
  return <svg className="icon" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={props.path} /></svg>;
}
export function BackBar(props: { title: string }): UINode {
  return (
    <div className="bar">
      <button id="back" className="round" onClick={back}><Icon path="M12 4 L6 10 L12 16" /></button>
      <div className="bar-title">{props.title}</div>
      <div className="round-space"></div>
    </div>
  );
}
export function Problem(): UINode {
  return problem.get() === "" ? <></> : <div id="problem" className="problem">{problem.get()}</div>;
}

// A screen that saves something. `save` returns what is wrong, and with nothing wrong the screen behind it comes back.
export function Form(props: { title: string; button: string; save: () => string; children: UIChildren; after?: UINode }): UINode {
  function submit(): void {
    problem.set(props.save());
    if (problem.get() === "") back();
  }
  return (
    <>
      <BackBar title={props.title} />
      <form className="page" onSubmit={submit}>
        {props.children}
        <Problem />
        <button id="save" className="action">{props.button}</button>
        {props.after}
      </form>
    </>
  );
}
export function Field(props: { id: string; label: string; hint: string; text: Signal<string>; focus?: boolean }): UINode {
  function typed(event: UIPointerEvent): void {
    props.text.set(event.value ?? "");
    problem.set("");
  }
  return (
    <div className="field">
      <label className="label" htmlFor={props.id}>{props.label}</label>
      <input id={props.id} className="input" type="text" placeholder={props.hint} value={props.text} autoFocus={props.focus === true} onInput={typed} />
    </div>
  );
}
export function Chip(props: { id: string; text: string; on: boolean; onChoose: () => void }): UINode {
  return <button type="button" id={props.id} className={props.on ? "chip chip-on" : "chip"} onClick={props.onChoose}>{props.text}</button>;
}
// One of a few.
export function Choices<T extends string | number>(props: { of: T[]; picked: Signal<T>; label?: string; unit?: string }): UINode {
  const chips = (
    <div className="choices">
      {props.of.map((one) => <Chip key={one} id={"pick-" + one} text={one + (props.unit ?? "")} on={props.picked.get() === one} onChoose={() => { props.picked.set(one); problem.set(""); }} />)}
    </div>
  );
  return props.label === undefined ? chips : <div className="line"><div className="label">{props.label}</div>{chips}</div>;
}
