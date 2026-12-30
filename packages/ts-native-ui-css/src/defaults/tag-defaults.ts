import "native:string";

// A folha de estilo do navegador (html.css do Chrome, medida no Chrome headless), em pares: as tags, com um espaco antes e depois de cada uma, e o que elas dizem. Fica em texto porque um
// app usa poucas: cada uma e lida na primeira vez que aparece. A tag de mais de um par soma os dois. Os `em` da margem sao da fonte do PROPRIO
// elemento, e os de `font-size`, da do pai.
// Nomes que nao sao tags: `native` e o <NativeView>, largo como o container e, sem altura dita, com a de um iframe; `input-*` e o <input> de cada
// `type`, com a caixa que o Chrome pinta (13x13), ou `-plain` quando o CSS pede `appearance: none`, que so guarda a margem; `dialog-open` e o
// <dialog open>, `dialog-modal` o que tambem tem `modal`, `-bar` e `-plain` sao a barra de <progress> e <meter> (`gauge.ts`), e `a-link` e o <a> com `href`, que e `a-active` enquanto alguem o aperta. Um nome depois de `hidden ` e o de um elemento com esse atributo.
export const TAG_STYLES: string[] = [
  " div section main article header footer nav aside form fieldset figcaption li dt details summary ", "display:block",
  " span picture label a a-link a-active ", "display:inline",
  " a-link a-active ", "color:#0000ee;text-decoration-line:underline",
  " a-active ", "color:#ff0000",
  " p dl ", "display:block;margin:1em 0",
  " blockquote figure ", "display:block;margin:1em 40px",
  " ul ol ", "display:block;margin:1em 0;padding:0 0 0 40px",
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
  " s strike del ", "text-decoration-line:line-through",
  " mark ", "background-color:#ffff00;color:#000000",
  " code kbd samp pre ", "font-family:monospace",
  // `font: -webkit-small-control`. A borda do botao e preta, e nao `currentcolor`: o texto branco do autor nao a muda.
  " button select input textarea ", "display:inline-block;color:#000000;font-size:13.333333333333334px",
  " button ", "box-sizing:border-box;padding:1px 6px;border:2px outset #000000",
  " select ", "box-sizing:border-box;border:1px solid #767676",
  " input ", "padding:1px 2px;border:2px inset #767676;background-color:white",
  " textarea ", "font-family:monospace;padding:2px;border:1px solid #767676;white-space:pre-wrap;overflow-wrap:break-word;overflow:auto",
  " input-checkbox input-radio input-checkbox-plain input-radio-plain ", "display:inline-block;box-sizing:border-box;padding:0",
  " input-checkbox input-checkbox-plain ", "margin:3px 3px 3px 4px",
  " input-radio input-radio-plain ", "margin:3px 3px 0 5px",
  " input-checkbox input-radio ", "width:13px;height:13px;border:1px solid #767676;background-color:white",
  " input-checkbox ", "border-radius:2px",
  " input-radio ", "border-radius:50%",
];
// O que a folha do navegador diz de uma tag; "" quando nada.
export function tagStyle(tagName: string): string {
  if (tagName.startsWith("hidden ")) return tagStyle(tagName.slice(7)) + "display:none";
  const own = ` ${tagName} `;
  let out = "";
  for (let i = 0; i + 1 < TAG_STYLES.length; i += 2) if (TAG_STYLES[i]!.includes(own)) out += TAG_STYLES[i + 1]! + ";";
  return out;
}
