import type { Signal, UINode } from "@meedwire/ts-native-ui";

export function Row(props: { name: string; className: Signal<string>; onClick: () => void; children?: UINode | UINode[] }): UINode {
  return <div id={props.name} className={props.className} onClick={props.onClick}>{props.children}</div>;
}
// The name is free here: what `<>` makes is not this.
export function Fragment(props: { name: string }): UINode { return <><div id={props.name} /></>; }
