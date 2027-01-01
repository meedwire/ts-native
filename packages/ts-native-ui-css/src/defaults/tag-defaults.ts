import "native:string";

// A folha de estilo do navegador (html.css do Chrome, medida no Chrome headless), em pares: as tags, com um espaco antes e depois de cada uma, e o que elas dizem. Fica em texto porque um
// app usa poucas: cada uma e lida na primeira vez que aparece. A tag de mais de um par soma os dois. Os `em` da margem sao da fonte do PROPRIO
// elemento, e os de `font-size`, da do pai.
// Nomes que nao sao tags: `native` e o <NativeView>, largo como o container e, sem altura dita, com a de um iframe; `input-*` e o <input> de cada
// `type`, com a caixa que o Chrome pinta (13x13), ou `-plain` quando o CSS pede `appearance: none`, que so guarda a margem; `dialog-open` e o
// <dialog open>, `dialog-modal` o que tambem tem `modal`, `-bar` e `-plain` sao a barra de <progress> e <meter> (`gauge.ts`), e `a-link` e o <a> com `href`, que e `a-active` enquanto alguem o aperta. Um nome depois de `hidden ` e o de um elemento com esse atributo.
export const TAG_STYLES: string[] = [
  " div section main article header footer nav aside form fieldset figcaption li dt details summary hgroup search ", "display:block",
  " span picture label a a-link a-active abbr abbr-title bdi data time q output ", "display:inline",
  " a-link a-active ", "color:#0000ee;text-decoration-line:underline",
  " a-active ", "color:#ff0000",
  " p dl ", "display:block;margin:1em 0",
  " blockquote figure ", "display:block;margin:1em 40px",
  " ul ol menu ", "display:block;margin:1em 0;padding:0 0 0 40px",
  " dd ", "display:block;margin:0 0 0 40px",
  " pre ", "display:block;margin:1em 0;white-space:pre",
  " address ", "display:block",
  " hr ", "display:block;margin:0.5em auto;border:1px inset #808080",
  " progress meter ", "display:inline-block;box-sizing:border-box;width:5em;height:1em;vertical-align:-0.2em",
  " progress ", "width:10em",
  " progress-bar good-bar fair-bar poor-bar progress-plain good-plain fair-plain poor-plain ", "display:block;box-sizing:border-box;width:100%;background-repeat:no-repeat;background-origin:border-box",
  " progress-bar good-bar fair-bar poor-bar good-plain fair-plain poor-plain ", "position:relative;top:25%;height:50%",
  " progress-bar good-bar fair-bar poor-bar ", "background-color:#efefef;border:1px solid #cbcbcb;border-radius:9999px",
  " progress-bar ", "border-color:#76767680;background-image:linear-gradient(#0075ff,#0075ff)",
  " good-bar ", "background-image:linear-gradient(#107c10,#107c10)",
  " fair-bar ", "background-image:linear-gradient(#ffb900,#ffb900)",
  " poor-bar ", "background-image:linear-gradient(#d83b01,#d83b01)",
  " progress-plain ", "height:100%;background-color:#808080;background-image:linear-gradient(#008000,#008000)",
  " good-plain ", "background-image:linear-gradient(#aadd77,#cceeaa 20%,#77aa33 45%,#77aa33 55%,#aadd77),linear-gradient(#dddddd,#eeeeee 20%,#cccccc 45%,#cccccc 55%,#dddddd)",
  " fair-plain ", "background-image:linear-gradient(#ffee77,#ffffcc 20%,#ddbb33 45%,#ddbb33 55%,#ffee77),linear-gradient(#dddddd,#eeeeee 20%,#cccccc 45%,#cccccc 55%,#dddddd)",
  " poor-plain ", "background-image:linear-gradient(#ff7777,#ffcccc 20%,#dd4444 45%,#dd4444 55%,#ff7777),linear-gradient(#dddddd,#eeeeee 20%,#cccccc 45%,#cccccc 55%,#dddddd)",
  " summary-marker ", "display:inline-block;width:0.66em;height:0.66em;margin-right:0.4em",
  " summary-open ", "transform:translateY(6.7%) rotate(90deg)",
  " native ", "display:block",
  " dialog ", "display:none",
  " dialog-open ", "display:block;position:absolute;left:0;right:0;width:fit-content;height:fit-content;margin:auto;border:3px solid;padding:1em;background-color:#ffffff;color:#000000",
  " dialog-modal ", "display:block;position:fixed;top:0;right:0;bottom:0;left:0;width:fit-content;height:fit-content;max-width:calc(100% - 6px - 2em);max-height:calc(100% - 6px - 2em);margin:auto;border:3px solid;padding:1em;overflow:auto;background-color:#ffffff;color:#000000",
  " ::backdrop ", "display:block;position:fixed;top:0;right:0;bottom:0;left:0;background-color:rgba(0,0,0,0.1)",
  " h1 ", "display:block;font-size:2em;margin:0.67em 0",
  " h2 ", "display:block;font-size:1.5em;margin:0.83em 0",
  " h3 ", "display:block;font-size:1.17em;margin:1em 0",
  " h4 ", "display:block;font-size:1em;margin:1.33em 0",
  " h5 ", "display:block;font-size:0.83em;margin:1.67em 0",
  " h6 ", "display:block;font-size:0.67em;margin:2.33em 0",
  " b strong h1 h2 h3 h4 h5 h6 ", "font-weight:700",
  " em i cite dfn var address ", "font-style:italic",
  " small sub sup ", "font-size:0.8333333333333334em",
  " sub ", "vertical-align:sub",
  " sup ", "vertical-align:super",
  " u ins ", "text-decoration-line:underline",
  " abbr-title ", "text-decoration-line:underline;text-decoration-style:dotted",
  // The quotes of a <q>, as boxes it makes: of the first level, and of any inside another.
  " q-open ", 'content:"\u201C"',
  " q-close ", 'content:"\u201D"',
  " q-open-inner ", 'content:"\u2018"',
  " q-close-inner ", 'content:"\u2019"',
  " s strike del ", "text-decoration-line:line-through",
  " mark ", "background-color:#ffff00;color:#000000",
  " code kbd samp pre ", "font-family:monospace",
  // `font: -webkit-small-control`. A borda do botao e preta, e nao `currentcolor`: o texto branco do autor nao a muda.
  " button select input textarea ", "display:inline-block;color:#000000;font-size:13.333333333333334px",
  " button ", "box-sizing:border-box;padding:1px 6px;border:2px outset #000000;background-color:#efefef;text-align:center",
  " fieldset ", "min-width:min-content;margin:0 2px;padding:0.35em 0.75em 0.625em;border:2px groove #efefef",
  " select ", "box-sizing:border-box;border:1px solid #767676",
  " datalist ", "display:none",
  " input ", "padding:1px 2px;border:2px inset #767676;background-color:white",
  " textarea ", "font-family:monospace;padding:2px;border:1px solid #767676;white-space:pre-wrap;overflow-wrap:break-word;overflow:auto",
  " input-checkbox input-radio input-checkbox-plain input-radio-plain ", "display:inline-block;box-sizing:border-box;padding:0",
  " input-checkbox input-checkbox-plain ", "margin:3px 3px 3px 4px",
  " input-radio input-radio-plain ", "margin:3px 3px 0 5px",
  " input-checkbox input-radio ", "width:13px;height:13px;border:1px solid #767676;background-color:white",
  " input-checkbox ", "border-radius:2px",
  " input-radio ", "border-radius:50%",
];
// As tabelas, que so estao na folha do app que tem uma (`useTables`). `-internal-center`: no meio, a menos que uma caixa em volta diga onde.
export const TABLE_STYLES: string[] = [
  " table ", "display:table;box-sizing:border-box;border-spacing:2px;border-color:#808080;text-indent:initial",
  " caption ", "display:table-caption;text-align:center",
  " colgroup ", "display:table-column-group",
  " col ", "display:table-column",
  " thead ", "display:table-header-group",
  " tbody ", "display:table-row-group",
  " tfoot ", "display:table-footer-group",
  " thead tbody tfoot ", "vertical-align:middle;border-color:inherit",
  " tr ", "display:table-row;vertical-align:inherit;border-color:inherit",
  " td th ", "display:table-cell;padding:1px;vertical-align:inherit",
  " th ", "font-weight:700;text-align:-internal-center",
];
// As listas e os itens, so na folha do app que tem uma (`useLists`): os marcadores, e as listas dentro de outras.
export const LIST_STYLES: string[] = [
  " ul-in ul-deep menu-in menu-deep ol-in ", "display:block;margin:1em 0;padding:0 0 0 40px",
  // A list inside another one has no margin of its own, and its discs are other shapes.
  " ul-in ul-deep menu-in menu-deep ol-in ", "margin:0",
  " ul menu ", "list-style-type:disc",
  " ul-in menu-in ", "list-style-type:circle",
  " ul-deep menu-deep ", "list-style-type:square",
  " ol ol-in ", "list-style-type:decimal",
  " li ", "display:list-item",
  " li-number ", "position:absolute;width:8em;margin-left:-8em;text-align:right;white-space:pre;text-indent:0;text-transform:none;font-variant-numeric:tabular-nums;pointer-events:none",
  " li-number-in ", "display:inline;white-space:pre;text-transform:none;font-variant-numeric:tabular-nums",
  " li-shape ", "position:absolute;width:0.31em;height:0.31em;margin-left:-0.64em;pointer-events:none;",
  " li-shape-in ", "display:inline-block;width:0.31em;height:0.31em;margin:0 0 0.125em 0;",
  " li-disc ", "border-radius:50%;background-color:currentColor;",
  " li-circle ", "box-sizing:border-box;border:1px solid;border-radius:50%;",
  " li-square ", "background-color:currentColor;",
];
// O <select>, o <datalist> e as opcoes, so na folha do app que tem um deles (`useSelects`).
export const SELECT_STYLES: string[] = [
  " select-off ", "display:inline-block;color:#000000;font-size:13.333333333333334px",
  // A <select>: its parts are boxes the engine makes (`gauge.ts`), and `-open` is how its list is while it is open.
  " select select-off ", "line-height:normal;box-sizing:border-box;border:1px solid #767676;background-color:#ffffff;white-space:pre",
  " select-off ", "color:#808080;opacity:0.7",
  " select-inner ", "display:flex;align-items:center;justify-content:space-between;height:100%;box-sizing:border-box;padding:1px 0 1px 4px",
  " select-inner-plain ", "display:flex",
  " select-icon ", "display:block;flex-shrink:0;width:8px;height:4.4px;margin:0 1.5px 0 2.5px",
  " select-icon-plain ", "display:none",
  // `overscroll-behavior` also gives the list its place in the tree while it is shut: without one it could not scroll when open.
  " select-list ", "display:block;height:0;overflow:hidden;overscroll-behavior:contain;visibility:hidden",
  " select-list-plain ", "display:block;height:0;overflow:hidden;overscroll-behavior:contain;visibility:hidden;margin-right:-16px",
  " select-list-open ", "display:block;position:absolute;overflow:auto;overscroll-behavior:contain;visibility:visible;background-color:#ffffff;color:#000000;box-shadow:0 0 0 1px #c8c8c8,0 4px 10px rgba(0,0,0,0.2)",
  " datalist-open ", "display:block;position:absolute;overflow:auto;overscroll-behavior:contain;visibility:visible;background-color:#ffffff;color:#000000;box-shadow:0 0 0 1px #c8c8c8,0 4px 10px rgba(0,0,0,0.2);font-size:13.333px;font-weight:400;font-style:normal;line-height:normal;text-align:left;text-transform:none;letter-spacing:normal;white-space:nowrap",
  " select-hint ", "display:block;font-size:12px;opacity:0.7",
  " option-gone ", "display:none",
  " select-group select-group-plain ", "display:none",
  " select-group-open ", "display:block;margin-left:-1.11em;padding:4px 14px 4px 2px",
  " optgroup ", "display:block;font-weight:700;padding-left:1.11em",
  " option option-lit option-off ", "display:block;font-weight:400;padding:4px 14px 4px 2px",
  " option-lit ", "background-color:#1967d2;color:#ffffff",
  " option-off ", "color:#808080",
];
// O <legend>, so na folha do app que tem um (`useLegends`).
export const LEGEND_STYLES: string[] = [" legend ", "display:block;padding:0 2px"];
// O que a folha do navegador diz de uma tag; "" quando nada.
export function tagStyle(tagName: string): string {
  if (tagName.startsWith("hidden ")) return tagStyle(tagName.slice(7)) + "display:none";
  // The name of a list or of an item with the marker that its `type` asks for.
  const type = tagName.indexOf("=");
  if (type > 0) return tagStyle(tagName.slice(0, type)) + "list-style-type:" + tagName.slice(type + 1) + ";";
  const own = ` ${tagName} `;
  let out = "";
  for (let i = 0; i + 1 < TAG_STYLES.length; i += 2) if (TAG_STYLES[i]!.includes(own)) out += TAG_STYLES[i + 1]! + ";";
  return out;
}
