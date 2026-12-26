import type { ParsedSelector, SelectorComponent } from "../types";
import { parseSelectorRuntime } from "./runtime";

// Atalho para o caso mais comum, que o motor casa sem percorrer `parts`: UMA parte,
// sem combinador, feita de no maximo um tipo, um id e uma classe (ou `*`), sem
// pseudo-classe, atributo ou negacao. Qualquer outra forma (`.a.b`, `a:hover`,
// `.a:not(.b)`, `a > b`) fica com `simpleSupported = false` e e casada por `parts`.
interface SelectorSimpleFields {
  tagName: string;
  id: string;
  className: string;
  universal: boolean;
  supported: boolean;
}

function selectorSimpleFields(components: SelectorComponent[]): SelectorSimpleFields {
  let tagName = "";
  let id = "";
  let className = "";
  let universal = false;
  let i = 0;
  while (i < components.length) {
    const component = components[i];
    i += 1;
    if (component === undefined || component.negated) return selectorSimpleUnsupported();
    if (component.type === "tag" && tagName.length === 0) tagName = component.value;
    else if (component.type === "id" && id.length === 0) id = component.value;
    else if (component.type === "class" && className.length === 0) className = component.value;
    else if (component.type === "universal") universal = true;
    else return selectorSimpleUnsupported();
  }
  const supported = universal || tagName.length > 0 || id.length > 0 || className.length > 0;
  return { tagName, id, className, universal, supported };
}

function selectorSimpleUnsupported(): SelectorSimpleFields {
  return { tagName: "", id: "", className: "", universal: false, supported: false };
}

export function parseSelector(selector: string): ParsedSelector {
  const parsed = parseSelectorRuntime(selector);
  const only = parsed.parts.length === 1 ? parsed.parts[0] : undefined;
  const simple = only === undefined ? selectorSimpleUnsupported() : selectorSimpleFields(only.components);
  return {
    text: parsed.text,
    specificity: parsed.specificity,
    parts: parsed.parts,
    simpleTagName: simple.tagName,
    simpleId: simple.id,
    simpleClassName: simple.className,
    simpleUniversal: simple.universal,
    simpleSupported: simple.supported,
    positionMask: parsed.positionMask,
    valid: parsed.valid,
    stateMask: parsed.stateMask,
    rightStateMask: parsed.rightStateMask,
    attributeNames: parsed.attributeNames,
  };
}
