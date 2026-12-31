/** The elements, attributes and events of HTML that a page may use, from the types of the UI and from those of the browser. */
import { join } from "node:path";
import ts from "typescript";

const ROOT = join(import.meta.dir, "../..");
export interface ElementSupport { tag: string; has: string[]; lacks: string[] }
export interface HtmlSupport { elements: ElementSupport[]; missing: string[]; svg: string[]; missingSvg: string[]; shared: string[]; missingShared: string[]; events: string[]; missingEvents: string[] }
/** What React calls it. The rest has the same name in lower case. */
const NAMES: Record<string, string> = { classname: "class", htmlfor: "for" };
const plain = (name: string): string => NAMES[name.toLowerCase()] ?? name.toLowerCase();
/** Of the DOM and not of a page: what is only read or is about the tree, by what the property is. */
const ONLY_DOM = new Set(["innerhtml", "innertext", "outertext", "outerhtml", "textcontent", "nodevalue", "scrolltop", "scrollleft", "classlist", "defaultvalue", "defaultchecked", "valueasnumber", "valueasdate", "indeterminate", "selectionstart", "selectionend", "selectiondirection", "slot", "text", "length", "selectedindex", "files", "returnvalue", "currenttime", "volume", "playbackrate", "defaultplaybackrate", "preservespitch", "srcobject", "defaultmuted", "disableremoteplayback", "commandforelement", "popovertargetelement", "align", "usemap", "lowsrc", "longdesc", "hspace", "vspace", "border", "name", "noshade", "compact", "clear"]);

export function htmlSupport(): HtmlSupport {
  const file = join(ROOT, "packages/ts-native-ui/src/jsx-types.ts"), program = ts.createProgram([file], { types: [], lib: ["lib.esnext.d.ts", "lib.dom.d.ts"], skipLibCheck: true, noEmit: true, allowImportingTsExtensions: true }), checker = program.getTypeChecker(), source = program.getSourceFile(file)!;
  const named = (name: string): ts.Type => checker.getDeclaredTypeOfSymbol(checker.resolveName(name, source, ts.SymbolFlags.Type, false)!);
  const properties = (type: ts.Type): string[] => (type.isUnion() ? type.types : [type]).flatMap((one) => checker.getPropertiesOfType(one).map((x) => x.name));
  const typeOf = (symbol: ts.Symbol): ts.Type => checker.getTypeOfSymbolAtLocation(symbol, source);
  const settable = (type: ts.Type): string[] => checker.getPropertiesOfType(type).filter((one) => {
    if (one.name.startsWith("on") || one.name.startsWith("aria") || ONLY_DOM.has(one.name.toLowerCase()) || (ts.getCheckFlags(one) & ts.CheckFlags.Readonly) !== 0) return false;
    return (ts.getCombinedModifierFlags(one.valueDeclaration!) & ts.ModifierFlags.Readonly) === 0 && checker.getSignaturesOfType(typeOf(one), ts.SignatureKind.Call).length === 0;
  }).map((one) => plain(one.name));
  // A tag typed as `UIRefused` is there for the message, and is not built: its type has a property that is a sentence.
  const refused = (type: ts.Type): boolean => properties(type).some((name) => name.includes(" "));
  // An attribute refused the same way is not one the element has.
  const built = (type: ts.Type): string[] => (type.isUnion() ? type.types : [type]).flatMap((one) => checker.getPropertiesOfType(one).filter((x) => !refused(checker.getNonNullableType(typeOf(x)))).map((x) => x.name));
  const ours = new Map(checker.getPropertiesOfType(named("UIIntrinsicElements")).map((one) => [one.name, typeOf(one)] as const).filter(([, type]) => !refused(type)));
  const tags = (name: string): ts.Symbol[] => checker.getPropertiesOfType(named(name)), html = tags("HTMLElementTagNameMap").filter((one) => one.name !== "html" && one.name !== "body"), svg = tags("SVGElementTagNameMap").map((one) => one.name), marked = new Set(["a", "script", "style", "title"]);
  const base = new Set(properties(named("UIBaseAttributes"))), all = settable(named("HTMLElement")), onlyShared = new Set(all);
  const elements = html.filter((one) => ours.has(one.name)).map((one) => {
    const has = [...new Set(built(ours.get(one.name)!).filter((name) => !base.has(name) && !name.startsWith("on") && name !== "key").map(plain))], known = new Set([...has, ...[...base].map(plain)]);
    return { tag: one.name, has: has.sort(), lacks: [...new Set(settable(typeOf(one)).filter((name) => !onlyShared.has(name) && !known.has(name)))].sort() };
  });
  const events = [...new Set([...ours.values()].flatMap(properties).filter((name) => /^on[A-Z]/.test(name)))].sort(), known = new Set(events.map((name) => name.toLowerCase()));
  known.add("ondblclick");
  return {
    elements, missing: html.map((one) => one.name).filter((name) => !ours.has(name)), svg: svg.filter((name) => ours.has(name)), missingSvg: svg.filter((name) => !ours.has(name) && !marked.has(name)),
    shared: [...base].filter((name) => !/^on[A-Z]/.test(name) && name !== "children" && name !== "key" && name !== "ref").map((name) => name === "className" ? "class" : name).sort(), missingShared: [...new Set(all.filter((name) => ![...base].map(plain).includes(name)))].sort(),
    events, missingEvents: checker.getPropertiesOfType(named("GlobalEventHandlers")).map((one) => one.name).filter((name) => name.startsWith("on") && !known.has(name) && !name.startsWith("onwebkit")),
  };
}
