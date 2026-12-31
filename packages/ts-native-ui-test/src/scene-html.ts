// O HTML minimo de `scene.html`, virado em elementos.
import "native:string";
import type { UINode, UIProps } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";

interface SceneHtmlNode {
  tagName: string;
  id: string;
  className: string;
  src: string;
  value: string;
  // Atributos de `<img>`/`<source>`. Ficam em campos proprios (e nao num mapa)
  // porque o harness compila nativo: um Record com chave dinamica por no seria
  // alocacao por elemento parseado.
  alt: string;
  srcset: string;
  sizes: string;
  width: string;
  height: string;
  viewBox: string;
  loading: string;
  crossorigin: string;
  media: string;
  mimeType: string;
  // Atributos de `<input>` que o runtime guarda (`type`, `placeholder`, `disabled`);
  // `mimeType` ja carrega o `type`. Mesma razao: campos proprios, nao um mapa.
  placeholder: string;
  disabled: boolean;
  // `checked` do HTML e o ATRIBUTO (estado inicial): vira `defaultChecked`. `name` agrupa radios; `forId` e o `for`
  // do `<label>` (a prop `htmlFor`).
  checked: boolean;
  name: string;
  forId: string;
  // O que esta escrito na abertura, para os atributos que qualquer elemento aceita.
  source: string;
  children: SceneHtmlNode[];
}

function sceneHtmlPlainNode(tagName: string, value: string): SceneHtmlNode {
  return {
    tagName,
    id: "",
    className: "",
    src: "",
    value,
    alt: "",
    srcset: "",
    sizes: "",
    width: "",
    height: "",
    viewBox: "",
    loading: "",
    crossorigin: "",
    media: "",
    mimeType: "",
    placeholder: "",
    disabled: false,
    checked: false,
    name: "",
    forId: "",
    source: "",
    children: [],
  };
}

function sceneReadAttr(source: string, name: string): string {
  const doubleNeedle = name + "=\"";
  let index = source.indexOf(doubleNeedle);
  if (index >= 0) {
    const start = index + doubleNeedle.length;
    const end = source.indexOf("\"", start);
    return end < 0 ? source.slice(start) : source.slice(start, end);
  }
  const singleNeedle = name + "='";
  index = source.indexOf(singleNeedle);
  if (index >= 0) {
    const start = index + singleNeedle.length;
    const end = source.indexOf("'", start);
    return end < 0 ? source.slice(start) : source.slice(start, end);
  }
  return "";
}

function sceneNormalizeText(value: string): string {
  let out = "";
  let pendingSpace = false;
  let index = 0;
  while (index < value.length) {
    const code = value.charCodeAt(index);
    if (code <= 32) {
      pendingSpace = out.length > 0;
    } else {
      if (pendingSpace) out += " ";
      out += value.charAt(index);
      pendingSpace = false;
    }
    index += 1;
  }
  return out;
}

// Elemento VOID do HTML: fecha sozinho com ou sem a barra. `<img src="a">` e `<img src="a" />` produzem o MESMO no.
function sceneHtmlIsVoidTag(raw: string): boolean {
  let end = 0;
  while (end < raw.length && raw.charCodeAt(end) > 32 && raw.charAt(end) !== "/") end += 1;
  const name = raw.slice(0, end);
  return name === "img" ||
    name === "source" ||
    name === "br" ||
    name === "col" ||
    name === "hr" ||
    name === "input" ||
    name === "meta" ||
    name === "link";
}

function sceneParseOpeningTag(source: string): SceneHtmlNode {
  let endName = 0;
  while (endName < source.length && source.charCodeAt(endName) > 32 && source.charAt(endName) !== "/") endName += 1;
  return {
    tagName: source.slice(0, endName),
    id: sceneReadAttr(source, "id"),
    className: sceneReadAttr(source, "class"),
    src: sceneReadAttr(source, "src"),
    value: sceneReadAttr(source, "value"),
    alt: sceneReadAttr(source, "alt"),
    srcset: sceneReadAttr(source, "srcset"),
    sizes: sceneReadAttr(source, "sizes"),
    width: sceneReadAttr(source, "width"),
    height: sceneReadAttr(source, "height"),
    viewBox: sceneReadAttr(source, "viewBox"),
    loading: sceneReadAttr(source, "loading"),
    crossorigin: sceneReadAttr(source, "crossorigin"),
    media: sceneReadAttr(source, "media"),
    mimeType: sceneReadAttr(source, "type"),
    placeholder: sceneReadAttr(source, "placeholder"),
    disabled: sceneHasBooleanAttr(source, "disabled"),
    checked: sceneHasBooleanAttr(source, "checked"),
    name: sceneReadAttr(source, "name"),
    forId: sceneReadAttr(source, "for"),
    source,
    children: [],
  };
}

// Atributo booleano (`<input disabled>` / `disabled=""`): presenca da palavra inteira
// depois do nome da tag, fora de valor entre aspas.
function sceneHasBooleanAttr(source: string, name: string): boolean {
  let quote = "";
  let index = 0;
  let wordStart = -1;
  while (index <= source.length) {
    const ch = index < source.length ? source.charAt(index) : " ";
    if (quote.length > 0) {
      if (ch === quote) quote = "";
    } else if (ch === "\"" || ch === "'") {
      quote = ch;
    } else if (ch === " " || ch === "=" || ch === "/") {
      if (wordStart >= 0 && source.slice(wordStart, index) === name) return true;
      wordStart = -1;
    } else if (wordStart < 0) {
      wordStart = index;
    }
    index += 1;
  }
  return false;
}

function sceneHtmlNodePushChild(parent: SceneHtmlNode, child: SceneHtmlNode): void {
  parent.children.push(child);
}

function sceneHtmlNodeChildCount(node: SceneHtmlNode): number {
  return node.children.length;
}

// Dentro de `<pre>` o texto chega como foi escrito; quem decide o que fazer com os espacos e `white-space`.
function sceneInPre(stack: SceneHtmlNode[], count: number): boolean {
  for (let i = 0; i < count; i++) if (stack[i]?.tagName === "pre") return true;
  return false;
}

function sceneParseHtml(markup: string): SceneHtmlNode {
  const root: SceneHtmlNode = sceneHtmlPlainNode("fragment", "");
  const stack: SceneHtmlNode[] = [root];
  let stackCount = 1;
  let index = 0;
  let lastInlineSibling = false;
  while (index < markup.length) {
    const lt = markup.indexOf("<", index);
    const textEnd = lt < 0 ? markup.length : lt;
    const rawText = markup.slice(index, textEnd);
    const coreText = sceneNormalizeText(rawText);
    // Conteudo MISTO (CSS Text 3 §4.1): o espaco entre texto e um elemento irmao e significativo (colapsa em UM): fica um
    // espaco nas bordas que encostam em QUALQUER irmao (o parser nao conhece o `display`: um `div` pode ser `inline-block`),
    // e um espaco entre dois elementos tambem. Quem apara o espaco nas bordas de bloco/linha e o motor (CSS Text 3 §4.1.2).
    const siblingBefore = lastInlineSibling;
    const siblingAfter = lt >= 0 && markup.charAt(lt + 1) !== "/" && markup.charAt(lt + 1) !== "!";
    const edgeLead = siblingBefore && rawText.length > 0 && rawText.charCodeAt(0) <= 32;
    const edgeTrail = siblingAfter && rawText.length > 0 && rawText.charCodeAt(rawText.length - 1) <= 32;
    const text = sceneInPre(stack, stackCount) ? rawText : coreText.length > 0
      ? (edgeLead ? " " : "") + coreText + (edgeTrail ? " " : "")
      : (siblingBefore && siblingAfter && rawText.length > 0 ? " " : "");
    if (text.length > 0) {
      sceneHtmlNodePushChild(
        stack[stackCount - 1] as SceneHtmlNode,
        sceneHtmlPlainNode("#text", text),
      );
    }
    if (lt < 0) break;
    const gt = markup.indexOf(">", lt + 1);
    if (gt < 0) break;
    const raw = markup.slice(lt + 1, gt);
    lastInlineSibling = raw.charAt(0) !== "!" &&
      (raw.charAt(0) === "/" || raw.charAt(raw.length - 1) === "/" || sceneHtmlIsVoidTag(raw));
    if (raw.charAt(0) === "/") {
      if (stackCount > 1) {
        stack.pop();
        stackCount -= 1;
      }
    } else if (raw.charAt(0) !== "!") {
      const selfClosing = raw.charAt(raw.length - 1) === "/" || sceneHtmlIsVoidTag(raw);
      const node = sceneParseOpeningTag(raw.charAt(raw.length - 1) === "/" ? raw.slice(0, raw.length - 1) : raw);
      sceneHtmlNodePushChild(stack[stackCount - 1] as SceneHtmlNode, node);
      if (!selfClosing) {
        stack.push(node);
        stackCount += 1;
      }
    }
    index = gt + 1;
  }
  return root;
}

function sceneHtmlNodeToUi(node: SceneHtmlNode | undefined): UINode | string {
  if (node === undefined) throw new Error("[ts-native-ui-test] parser HTML produziu node indefinido");
  if (node.tagName === "#text") return node.value;
  const children: Array<UINode | string> = [];
  let childCount = 0;
  let index = 0;
  const htmlChildCount = sceneHtmlNodeChildCount(node);
  let textOnlyValue = "";
  if (htmlChildCount === 1) {
    const onlyChild = node.children[0] as SceneHtmlNode;
    if (onlyChild.tagName === "#text") textOnlyValue = onlyChild.value;
  }
  while (index < htmlChildCount) {
    children.push(sceneHtmlNodeToUi(node.children[index] as SceneHtmlNode));
    childCount += 1;
    index += 1;
  }
  if (node.tagName === "fragment") {
    if (childCount === 1) return children[0] as UINode;
    return jsx("div", { children });
  }
  let childValue: UINode | string | Array<UINode | string> | undefined = undefined;
  if (textOnlyValue.length < 1) {
    if (childCount === 1) childValue = children[0] as UINode | string;
    else if (childCount > 1) childValue = children;
  }
  const value = node.value.length > 0 ? node.value : textOnlyValue;
  const tag = node.tagName, props: UIProps = { children: childValue, value, id: node.id, className: node.className };
  if (sceneHasBooleanAttr(node.source, "hidden")) props.hidden = true;
  if (node.disabled) props.disabled = true;
  if (tag === "img" || tag === "source") {
    props.src = node.src;
    props.alt = node.alt;
    props.srcset = node.srcset;
    props.sizes = node.sizes;
    props.width = node.width;
    props.height = node.height;
    props.loading = node.loading;
    props.crossorigin = node.crossorigin;
    props.media = node.media;
    props.type = node.mimeType;
  } else if (tag === "td" || tag === "th") {
    props.colSpan = sceneReadAttr(node.source, "colspan");
    props.rowSpan = sceneReadAttr(node.source, "rowspan");
  } else if (tag === "col" || tag === "colgroup") {
    props.span = sceneReadAttr(node.source, "span");
  } else if (tag === "svg") {
    props.width = node.width;
    props.height = node.height;
    props.viewBox = node.viewBox;
  } else if (tag === "input") {
    props.type = said(node.mimeType);
    props.placeholder = said(node.placeholder);
    props.name = said(node.name);
    if (node.checked) props.defaultChecked = true;
  } else if (tag === "textarea") {
    props.placeholder = said(node.placeholder);
    props.rows = said(sceneReadAttr(node.source, " rows"));
    props.cols = said(sceneReadAttr(node.source, " cols"));
  } else if (tag === "label") props.htmlFor = said(node.forId);
  else if (tag === "progress" || tag === "meter") {
    props.value = said(sceneReadAttr(node.source, " value"));
    props.min = said(sceneReadAttr(node.source, " min"));
    props.max = said(sceneReadAttr(node.source, " max"));
    props.low = said(sceneReadAttr(node.source, " low"));
    props.high = said(sceneReadAttr(node.source, " high"));
    props.optimum = said(sceneReadAttr(node.source, " optimum"));
  } else {
    if (sceneHasBooleanAttr(node.source, "open")) props.open = true;
    if (node.source.includes(" href=")) props.href = sceneReadAttr(node.source, " href");
  }
  return jsx(tag, props);
}
function said(text: string): string | undefined { return text.length > 0 ? text : undefined; }

/**
 * Converte um markup HTML mínimo (o mesmo subset aceito por `scene.html()`) em um
 * `UINode` renderável, sem passar pela describe API. Exposto para harnesses que
 * precisam da MESMA fonte html/css nos dois lados de uma comparação (ex.:
 * `fixtures/screens/css-conformance`, onde o browser-oráculo e o engine consomem o mesmo
 * catálogo). Atributos suportados: `id`, `class`, `src`, `value` (ver
 * `sceneParseOpeningTag`); sem comentários HTML nem `style=""` inline.
 */
export function sceneApiHtmlToUiNode(markup: string): UINode {
  return sceneHtmlNodeToUi(sceneParseHtml(markup));
}
