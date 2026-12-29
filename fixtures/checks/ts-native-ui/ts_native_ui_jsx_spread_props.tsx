import { console } from "native:console";
import { attributeText, isComponentNode, isElement, signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs, type UIChildren } from "@meedwire/ts-native-ui/jsx-runtime";
import { StyleSheet, View, type StyleProp } from "@meedwire/ts-native-ui-react-native";

// `{...props}` in JSX: copied in its place, the last one of a name counts, and what is not there stays out.

interface CardProps { id: string; title?: string; className?: string; size?: number; onPress?: () => void; children?: UIChildren }
interface BoxProps { id: string; className?: string; placeholder?: string }

function Card(props: CardProps): UINode {
  console.log("  card id=" + props.id + " title=" + (props.title ?? "none") + " class=" + (props.className ?? "none") + " size=" + String(props.size ?? -1) + " press=" + String(props.onPress !== undefined) + " inside=" + String(props.children !== undefined));
  return <div id={props.id} className={props.className}>{props.children}</div>;
}
function show(what: string, node: UINode): void {
  console.log(what);
  let made = node;
  while (isComponentNode(made)) { const inside = made.component(made.props); if (typeof inside !== "object" || inside === null || Array.isArray(inside)) return; made = inside; }
  if (isElement(made)) console.log("  id=" + made.id + " class=" + attributeText(made, "className") + " placeholder=" + attributeText(made, "placeholder") + " children=" + String(made.children.length));
}

let runs = 0;
function given(): CardProps { runs += 1; return { size: 3, id: "a", title: "T" }; }
const base: CardProps = { size: 3, id: "a", title: "T", onPress: () => {} };
show("component", <Card {...base} />);
show("after", <Card {...base} title="new" className="c" />);
show("before", <Card title="old" className="c" {...base} />);
show("two", <Card {...base} {...{ id: "b", size: 9 }} />);
show("children", <Card {...base}><p>x</p></Card>);
show("once", <Card {...given()} size={5} />);
console.log("  runs=" + String(runs));
const { id, ...rest } = base;
show("rest of " + id, <Card id="z" {...rest} />);

const box: BoxProps = { id: "box", placeholder: "type" };
show("element", <input {...box} />);
show("element after", <input {...box} id="new" className="k" />);
show("element before", <input className="k" {...box} />);
show("element children", <div {...box}><p>x</p><p>y</p></div>);
const name = signal("live");
const alive = { id: "s", className: name };
show("signal", <div {...alive} />);

const styles = StyleSheet.create({ box: { width: 10, color: "red" }, big: { width: 20, height: 5 } });
function styled(what: string, style: StyleProp): void { const { width, height, color } = StyleSheet.flatten(style); console.log(what + " " + String(width) + " " + String(height) + " " + String(color)); }
styled("style", styles.box);
styled("list", [styles.box, runs === 1 && styles.big, runs === 2 && { color: "blue" }, [null, { color: "green" }]]);
styled("compose", StyleSheet.compose(styles.big, styles.box));
show("view", <View {...{ testID: "v" }} style={[styles.box, StyleSheet.absoluteFill]} />);
console.log("DONE");
