import type { DefaultParsedValues } from "../types";
import type { ParsedListValue } from "../types";
import { col, kw, len, num } from "../values/factories";

// Margem do UA de checkbox (3px 3px 3px 4px) e de radio (3px 3px 0 5px), medida no Chrome headless.
const checkboxMargin: ParsedListValue = { kind: "list", items: [len(3, "px"), len(3, "px"), len(3, "px"), len(4, "px")] };
const radioMargin: ParsedListValue = { kind: "list", items: [len(3, "px"), len(3, "px"), len(0, "px"), len(5, "px")] };

// `margin: <v>em 0` (so o eixo vertical).
function verticalMarginEm(v: number): ParsedListValue {
  return { kind: "list", items: [len(v, "em"), len(0, "px"), len(v, "em"), len(0, "px")] };
}
// `margin: <v>em <side>px`.
function verticalAndSideMargin(v: number, side: number): ParsedListValue {
  return { kind: "list", items: [len(v, "em"), len(side, "px"), len(v, "em"), len(side, "px")] };
}
// `<x> 0 0 <side>px`: so o lado esquerdo (`padding-left: 40px` de ul/ol, `margin-left: 40px` de dd).
function leftPadding(side: number): ParsedListValue {
  return { kind: "list", items: [len(0, "px"), len(0, "px"), len(0, "px"), len(side, "px")] };
}
// `padding: <v>px <h>px`.
function sidesPx(v: number, h: number): ParsedListValue {
  return { kind: "list", items: [len(v, "px"), len(h, "px"), len(v, "px"), len(h, "px")] };
}
// h1..h6: font-size em do PAI, bold, margem vertical em do PROPRIO elemento.
function heading(tagName: string, fontSizeEm: number, marginEm: number): { tagName: string; values: DefaultParsedValues } {
  return {
    tagName: tagName,
    values: {
      display: kw("block"),
      "font-size": len(fontSizeEm, "em"),
      "font-weight": num(700),
      margin: verticalMarginEm(marginEm),
    },
  };
}

export const tagDefaultValues: Array<{
  tagName: string;
  values: DefaultParsedValues;
}> = [
  { tagName: "div", values: { display: kw("block") } },
  { tagName: "span", values: { display: kw("inline") } },
  // Folha de UA do Chrome (html.css), medida no Chrome headless. Os valores em `em` da folha de UA resolvem contra o
  // font-size do PROPRIO elemento (margem) ou do pai (font-size); quem consome resolve nessa ordem.
  { tagName: "section", values: { display: kw("block") } },
  { tagName: "main", values: { display: kw("block") } },
  { tagName: "article", values: { display: kw("block") } },
  { tagName: "header", values: { display: kw("block") } },
  { tagName: "footer", values: { display: kw("block") } },
  { tagName: "nav", values: { display: kw("block") } },
  { tagName: "aside", values: { display: kw("block") } },
  { tagName: "address", values: { display: kw("block"), "font-style": kw("italic") } },
  { tagName: "p", values: { display: kw("block"), margin: verticalMarginEm(1) } },
  { tagName: "pre", values: { display: kw("block"), margin: verticalMarginEm(1), "font-family": kw("monospace"), "white-space": kw("pre") } },
  { tagName: "blockquote", values: { display: kw("block"), margin: verticalAndSideMargin(1, 40) } },
  { tagName: "figure", values: { display: kw("block"), margin: verticalAndSideMargin(1, 40) } },
  { tagName: "form", values: { display: kw("block") } },
  { tagName: "fieldset", values: { display: kw("block") } },
  { tagName: "ul", values: { display: kw("block"), margin: verticalMarginEm(1), padding: leftPadding(40) } },
  { tagName: "ol", values: { display: kw("block"), margin: verticalMarginEm(1), padding: leftPadding(40) } },
  { tagName: "li", values: { display: kw("block") } },
  { tagName: "dl", values: { display: kw("block"), margin: verticalMarginEm(1) } },
  { tagName: "dt", values: { display: kw("block") } },
  { tagName: "dd", values: { display: kw("block"), margin: leftPadding(40) } },
  { tagName: "hr", values: { display: kw("block"), margin: { kind: "list", items: [len(0.5, "em"), kw("auto"), len(0.5, "em"), kw("auto")] }, "border-width": len(1, "px"), "border-style": kw("inset"), "border-color": col(128, 128, 128, 1, "#808080") } },
  { tagName: "picture", values: { display: kw("inline") } },
  // Componente do sistema (`ts-native-ui/native`): largo como o container e, sem altura dita, com a de um iframe.
  { tagName: "native", values: { display: kw("block"), height: len(150, "px") } },
  // Texto em linha da folha de UA: so o que a tag muda; o resto herda.
  { tagName: "b", values: { "font-weight": num(700) } },
  { tagName: "strong", values: { "font-weight": num(700) } },
  { tagName: "em", values: { "font-style": kw("italic") } },
  { tagName: "i", values: { "font-style": kw("italic") } },
  { tagName: "cite", values: { "font-style": kw("italic") } },
  { tagName: "dfn", values: { "font-style": kw("italic") } },
  { tagName: "var", values: { "font-style": kw("italic") } },
  { tagName: "small", values: { "font-size": len(1 / 1.2, "em") } },
  { tagName: "u", values: { "text-decoration-line": kw("underline") } },
  { tagName: "ins", values: { "text-decoration-line": kw("underline") } },
  { tagName: "s", values: { "text-decoration-line": kw("line-through") } },
  { tagName: "strike", values: { "text-decoration-line": kw("line-through") } },
  { tagName: "del", values: { "text-decoration-line": kw("line-through") } },
  { tagName: "mark", values: { "background-color": col(255, 255, 0, 1, "#ffff00"), color: col(0, 0, 0, 1, "#000000") } },
  { tagName: "sub", values: { "font-size": len(1 / 1.2, "em"), "vertical-align": kw("sub") } },
  { tagName: "sup", values: { "font-size": len(1 / 1.2, "em"), "vertical-align": kw("super") } },
  { tagName: "code", values: { "font-family": kw("monospace") } },
  { tagName: "kbd", values: { "font-family": kw("monospace") } },
  { tagName: "samp", values: { "font-family": kw("monospace") } },
  // Controles de formulario: `font: -webkit-small-control` (13.3333px), margem 0. Caixa e borda por tag (Chrome):
  // `button`/`select` sao border-box; `input` de texto e `textarea` content-box.
  {
    tagName: "button",
    values: {
      display: kw("inline-block"),
      color: col(0, 0, 0, 1, "#000000"),
      "font-size": len(40 / 3, "px"),
      "box-sizing": kw("border-box"),
      padding: sidesPx(1, 6),
      "border-width": len(2, "px"),
      "border-style": kw("outset"),
      // computed do Chrome (buttonborder): preto, nao currentcolor (o texto branco do autor nao muda a borda).
      "border-color": col(0, 0, 0, 1, "#000000"),
    },
  },
  {
    tagName: "select",
    values: {
      display: kw("inline-block"),
      color: col(0, 0, 0, 1, "#000000"),
      "font-size": len(40 / 3, "px"),
      "box-sizing": kw("border-box"),
      "border-width": len(1, "px"),
      "border-style": kw("solid"),
      "border-color": col(118, 118, 118, 1, "#767676"),
    },
  },
  {
    tagName: "textarea",
    values: {
      display: kw("inline-block"),
      color: col(0, 0, 0, 1, "#000000"),
      "font-size": len(40 / 3, "px"),
      "font-family": kw("monospace"),
      padding: len(2, "px"),
      "border-width": len(1, "px"),
      "border-style": kw("solid"),
      "border-color": col(118, 118, 118, 1, "#767676"),
    },
  },
  heading("h1", 2, 0.67),
  heading("h2", 1.5, 0.83),
  heading("h3", 1.17, 1),
  heading("h4", 1, 1.33),
  heading("h5", 0.83, 1.67),
  heading("h6", 0.67, 2.33),
  // `<label>` e inline (HTML UA), como `span`.
  { tagName: "label", values: { display: kw("inline") } },
  // `<input type=checkbox|radio>`. O NOME NAO E UMA TAG: `SelectorNode.defaultsName` o escolhe pelo `type`
  // (e `-plain` quando o CSS pede `appearance: none`). Aparencia nativa: 13x13, `box-sizing: border-box`, margem
  // do UA, e a caixa desenhada com borda/fundo/raio — o que o Chrome pinta nativamente. `-plain`: o Chrome nao
  // da tamanho (0x0 sem `width`/`height`), borda nem fundo; sobram so `display`, `box-sizing` e a margem.
  {
    tagName: "input-checkbox",
    values: {
      display: kw("inline-block"),
      "box-sizing": kw("border-box"),
      width: len(13, "px"),
      height: len(13, "px"),
      margin: checkboxMargin,
      padding: len(0, "px"),
      "border-width": len(1, "px"),
      "border-color": col(118, 118, 118, 1, "#767676"),
      "border-radius": len(2, "px"),
      "background-color": col(255, 255, 255, 1, "white"),
    },
  },
  {
    tagName: "input-radio",
    values: {
      display: kw("inline-block"),
      "box-sizing": kw("border-box"),
      width: len(13, "px"),
      height: len(13, "px"),
      margin: radioMargin,
      padding: len(0, "px"),
      "border-width": len(1, "px"),
      "border-color": col(118, 118, 118, 1, "#767676"),
      "border-radius": len(50, "%"),
      "background-color": col(255, 255, 255, 1, "white"),
    },
  },
  {
    tagName: "input-checkbox-plain",
    values: { display: kw("inline-block"), "box-sizing": kw("border-box"), margin: checkboxMargin, padding: len(0, "px") },
  },
  {
    tagName: "input-radio-plain",
    values: { display: kw("inline-block"), "box-sizing": kw("border-box"), margin: radioMargin, padding: len(0, "px") },
  },
  {
    tagName: "input",
    values: {
      display: kw("inline-block"),
      color: col(0, 0, 0, 1, "#000000"),
      "font-size": len(40 / 3, "px"),
      padding: sidesPx(1, 2),
      "border-width": len(2, "px"),
      "border-style": kw("inset"),
      "border-color": col(118, 118, 118, 1, "#767676"),
      "background-color": col(255, 255, 255, 1, "white"),
    },
  },
];
