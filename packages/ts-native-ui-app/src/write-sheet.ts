// The stylesheet of an app, read when it is compiled and written as `box-tree/ready-sheet.ts` reads it: a program has only tables, and the
// cost of its rules is that of the ones its screens match. Runs in Bun, with the same parser and the same cascade as the app.
import { mathProgramCode, mathProgramText, parse, type Declaration, type MediaNode, type ParsedScalarValue, type ParsedValue, type SelectorPart } from "@meedwire/ts-native-ui-css";
import { declarationEntries } from "@meedwire/ts-native-ui-engine/box-tree/cascade";
import { COMBINATORS, COMPONENTS, C_NAMED, FACE_STYLES, LOWEST_ID, MEDIA_KINDS, STATES, V_CALC, V_COLOR, V_KEYWORD, V_LENGTH, V_LIST, V_NUMBER, V_STRING } from "@meedwire/ts-native-ui-engine/box-tree/ready-sheet";

export interface WrittenSheet { sheet: string; rules: string; words: string[]; numbers: number[] }

export function writeSheet(css: string): WrittenSheet {
  const words: string[] = [], numbers: number[] = [], wordAt = new Map<string, number>(), numberAt = new Map<number, number>();
  let text = "";
  const put = (n: number): void => {
    if (!Number.isInteger(n) || n < 0) throw new Error(`write-sheet: ${n} is not a cell`);
    let rest = n;
    while (rest > 31) { text += String.fromCharCode(48 + 32 + rest % 32); rest = Math.floor(rest / 32); }
    text += String.fromCharCode(48 + rest);
  };
  const flag = (on: boolean): void => put(on ? 1 : 0);
  const word = (w: string): void => {
    let at = wordAt.get(w);
    if (at === undefined) { at = words.push(w) - 1; wordAt.set(w, at); }
    put(at);
  };
  const number = (n: number): void => {
    if (Number.isInteger(n) && n >= 0 && n < 2 ** 40 && !Object.is(n, -0)) { put(n * 2); return; }
    let at = numberAt.get(n);
    if (at === undefined) { at = numbers.push(n) - 1; numberAt.set(n, at); }
    put(at * 2 + 1);
  };
  const place = <T>(list: readonly T[], one: T): void => put(list.indexOf(one));
  const each = <T>(list: readonly T[], write: (one: T) => void): void => { put(list.length); list.forEach(write); };

  const value = (v: ParsedValue): void => { if (v.kind === "list") { put(V_LIST); each(v.items, scalar); } else scalar(v); };
  const scalar = (v: ParsedScalarValue): void => {
    switch (v.kind) {
      case "keyword": put(V_KEYWORD); word(v.value); break;
      case "string": put(V_STRING); word(v.value); break;
      case "number": put(V_NUMBER); number(v.value); number(v.numberValue); break;
      // Its value is a place in a table of this process: the app gets what is there.
      case "length":
        if (v.unit === "calc") { put(V_CALC); word(mathProgramText(v.value)); each(mathProgramCode(v.value), number); break; }
        put(V_LENGTH); number(v.value); word(v.unit); number(v.numberValue); word(v.unitText); break;
      case "color": put(V_COLOR); number(v.r); number(v.g); number(v.b); number(v.a); word(v.text); break;
    }
  };
  const parts = (list: SelectorPart[]): void => each(list, (part) => {
    place(COMBINATORS, part.combinator);
    each(part.components, (c) => {
      const kind = COMPONENTS.indexOf(c.type);
      put(kind); word(c.value);
      if (kind < C_NAMED) return;
      place(STATES, c.pseudoState); word(c.attributeOperator); word(c.attributeValue); flag(c.negated); number(c.nthA); number(c.nthB); flag(c.attributeIgnoreCase);
      each(c.group, parts); number(c.groupSpecificity);
    });
  });
  const media = (n: MediaNode): void => {
    place(MEDIA_KINDS, n.kind); each(n.children, media); word(n.feature); flag(n.hasMin); number(n.min); flag(n.minInclusive); flag(n.hasMax); number(n.max); flag(n.maxInclusive);
    flag(n.booleanContext); word(n.ident);
  };
  const declaration = (d: Declaration): void => { word(d.property); word(d.rawValue); value(d.value); flag(d.important); };

  const source = parse(css), offsets: number[] = [];
  for (const rule of source.rules) {
    offsets.push(text.length);
    each(declarationEntries(rule.body), (e) => { put((e.id + LOWEST_ID) * 2 + (e.important ? 1 : 0)); value(e.value); if (e.id < 0) { word(e.name); word(e.raw); } });
  }
  const rules = text;
  text = "";
  flag(source.moves); number(source.positionMask); number(source.stateMask); number(source.rightStateMask); each(source.attributeNames, word);
  each(source.mediaConditions, (m) => { put(m.parent + 1); each(m.queries, (q) => { flag(q.negated); word(q.mediaType); flag(q.root !== undefined); if (q.root !== undefined) media(q.root); }); });
  each(source.keyframes, (k) => { word(k.name); each(k.stops, (s) => { number(s.offset); word(s.timing); each(s.declarations, declaration); }); });
  each(source.fontFaces, (f) => { word(f.family); number(f.weight); place(FACE_STYLES, f.style); put(f.order); each(f.sources, (s) => { word(s.url); word(s.format ?? ""); }); });
  each(source.rules, (rule) => {
    put(0 - rule.layer); put(rule.mediaId + 1); put(offsets[rule.order]!);
    each(rule.selectors, (s) => {
      word(s.text); number(s.specificity); parts(s.parts); word(s.simpleTagName); word(s.simpleId); word(s.simpleClassName); flag(s.simpleUniversal); flag(s.simpleSupported);
      number(s.positionMask); number(s.stateMask); number(s.rightStateMask); each(s.attributeNames, word);
    });
  });
  return { sheet: text, rules, words, numbers };
}
