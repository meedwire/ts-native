/**
 * What the map asks about CSS. Each piece is drawn in a cell of its own by the engine and by Chrome (`pictures.ts`): nothing here says whether
 * it is supported. `&` is the element of the cell; a piece without braces is what is declared on it.
 *
 * `boxes`: a box with three smaller ones. `text`: a box with words. `one`: a colored box alone.
 */
export interface Drawing { name: string; css: string; scene?: "boxes" | "text" | "one" | /** Words that are only spaces, so nothing is over their lines. */ "line"; /** What is in the cell in place of a scene: an element with the style it is born with. */ html?: string }
export interface Drawings { title: string; drawings: Drawing[] }

const boxes = (...all: string[]): Drawing[] => all.map((css) => ({ name: css, css }));
const text = (...all: string[]): Drawing[] => all.map((css) => ({ name: css, css, scene: "text" }));
const line = (...all: string[]): Drawing[] => all.map((css) => ({ name: css, css, scene: "line" }));
const one = (...all: string[]): Drawing[] => all.map((css) => ({ name: css, css, scene: "one" }));
const rule = (name: string, css: string, scene?: Drawing["scene"]): Drawing => ({ name, css, scene });

export const CSS: Drawings[] = [
  { title: "Caixa e tamanho", drawings: [
    ...one("width: 50%", "height: 30px", "min-width: 80px", "max-width: 20px", "min-height: 50px", "max-height: 10px", "margin: 4px 8px", "margin: 0 auto", "margin-left: -10px", "margin-inline: 12px", "margin-block-start: 9px",
      "padding: 10px", "padding-inline-start: 14px", "box-sizing: border-box; padding: 20px", "aspect-ratio: 3 / 1; height: auto", "width: calc(100% - 30px)", "width: min(70px, 90%)", "width: max(20px, 60%)", "width: clamp(10px, 70%, 60px)",
      "width: 3rem", "width: 2em", "width: 10vw", "height: 5vh", "width: 6vmin", "width: 6vmax", "height: 4dvh", "width: 4ch", "width: 4ex", "width: 2cm", "width: 1in", "width: 40pt", "inline-size: 70px", "block-size: 12px",
      "border: 3px solid #0a7", "border-width: 1px 6px; border-style: solid", "border-top: 5px solid #d20", "border-inline-start: 5px solid #d20", "border: 4px dashed #000", "border: 4px dotted #000", "border: 6px double #000", "border: 6px groove #888", "border: 6px inset #888",
      "border-radius: 12px", "border-radius: 50%", "border-radius: 20px 4px", "border-radius: 30px / 10px", "border-start-start-radius: 14px", "outline: 3px solid #d20", "outline: 2px dashed #d20; outline-offset: 4px", "visibility: hidden", "opacity: 0.4", "zoom: 1.5"),
    ...text("width: fit-content", "width: min-content", "width: max-content", ),
  ] },
  { title: "Posição e camadas", drawings: [
    ...one("position: relative; top: 6px; left: 9px", "position: absolute; right: 4px; bottom: 6px", "position: absolute; inset: 8px; width: auto; height: auto", "position: absolute; inset-inline-start: 40px", "position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%)", "float: right"),
    rule("position: sticky", "& { overflow: auto; height: 40px } & > :nth-child(1) { position: sticky; top: 4px; margin-top: 10px }"),
    rule("z-index", "& > :nth-child(1) { position: absolute; z-index: 2; width: 50px; height: 40px } & > :nth-child(2) { position: absolute; z-index: 1; width: 70px; height: 20px }"),
    rule("clear: both", "& > * { float: left } & > :nth-child(2) { clear: both }"),
    ...boxes("overflow: hidden; height: 20px", "overflow: clip; height: 20px"),
  ] },
  { title: "Display", drawings: [
    ...boxes("display: none", "display: flex", "display: inline-flex", "display: grid; grid-template-columns: 1fr 1fr", "display: inline-grid; grid-template-columns: 20px 20px", "display: contents", "display: inline-block; width: auto"),
    rule("display: flow-root", "& { display: flow-root } & > :first-child { margin-top: 10px }"), rule("display: table", "& { display: table; width: auto }"),
    rule("display: inline-block (filhos)", "& > * { display: inline-block }"), rule("display: table-cell (filhos)", "& { display: table } & > * { display: table-cell }"), rule("display: list-item", "& { padding-left: 20px } & > * { display: list-item }"),
    rule("columns: 2", "columns: 2"),
  ] },
  { title: "Flexbox", drawings: [
    ...["flex-direction: row-reverse", "flex-direction: column; align-items: flex-end", "flex-direction: column-reverse", "flex-wrap: wrap; width: 50px", "flex-wrap: wrap-reverse; width: 50px", "flex-flow: column wrap; height: 40px", "justify-content: center", "justify-content: flex-end", "justify-content: space-between", "justify-content: space-around", "justify-content: space-evenly",
      "align-items: center", "align-items: flex-end", "align-items: baseline", "align-content: center; flex-wrap: wrap; width: 50px", "gap: 8px", "row-gap: 9px; flex-direction: column", "place-content: center end"].map((css) => rule(css, `display: flex; height: 56px; ${css}`)),
    ...["flex: 1", "flex: 2 1 10px", "flex-grow: 1", "flex-shrink: 0; width: 90px", "flex-basis: 40px", "align-self: flex-end", "order: 5", "margin-left: auto"].map((css) => rule(css, `& { display: flex; height: 56px } & > :nth-child(2) { ${css} }`)),
  ] },
  { title: "Grid", drawings: [
    ...["grid-template-columns: 30px 1fr", "grid-template-columns: repeat(3, 1fr)", "grid-template-columns: repeat(auto-fill, 30px)", "grid-template-columns: repeat(auto-fit, minmax(20px, 1fr))", "grid-template-columns: minmax(10px, 1fr) 2fr", "grid-template-columns: fit-content(40px) 1fr", "grid-template-rows: 10px 30px", "grid-auto-rows: 9px", "grid-auto-columns: 25px; grid-auto-flow: column",
      "grid-template-columns: 1fr 1fr; gap: 6px", "grid-template-columns: 1fr 1fr; justify-items: center", "grid-template-columns: 1fr 1fr; align-items: end", "grid-template-columns: 20px 20px; justify-content: center", "grid-template: 20px 20px / 1fr 1fr", "grid: auto-flow / 1fr 1fr"].map((css) => rule(css, `display: grid; height: 56px; ${css}`)),
    rule("grid-auto-flow: dense", "& { display: grid; grid-template-columns: 1fr 1fr 1fr; grid-auto-flow: dense } & > :nth-child(-n+2) { grid-column: span 2 }"),
    ...["grid-column: 2", "grid-column: 1 / span 2", "grid-row: 2", "grid-row: 1 / 3", "grid-area: 2 / 1", "justify-self: end", "align-self: center", "grid-column: 1 / -1"].map((css) => rule(css, `& { display: grid; grid-template-columns: 1fr 1fr; height: 56px } & > :nth-child(1) { ${css} }`)),
    rule("grid-template-areas", "& { display: grid; grid-template-areas: 'a b' 'c c' } & > :nth-child(1) { grid-area: c } & > :nth-child(2) { grid-area: b } & > :nth-child(3) { grid-area: a }"),
    rule("nome de linha: [meio]", "& { display: grid; grid-template-columns: 20px [meio] 1fr } & > :nth-child(1) { grid-column: meio }"),
    rule("grid-template-columns: subgrid", "& { display: grid; grid-template-columns: 50px 20px } & > :nth-child(1) { display: grid; grid-column: 1 / 3; width: auto; grid-template-columns: subgrid }"),
    
  ] },
  { title: "Texto", drawings: [
    rule("font-style: italic, com fonte sem letra itálica", "font-style: italic", "text"), ...line("text-decoration: underline", "text-decoration: line-through #d20", "text-decoration: overline", "text-decoration: underline wavy", "text-decoration: underline dotted", "text-decoration-thickness: 10px; text-decoration-line: underline", "text-underline-offset: 14px; text-decoration-line: underline"),
    ...text("color: #d20", "font-size: 20px", "font-size: larger", "font-weight: 700", "font: 700 18px/1.2 Roboto", "line-height: 2", "line-height: 24px", "letter-spacing: 3px", "word-spacing: 9px", "text-align: center", "text-align: right", "text-align: end", "text-align: justify; width: 90px", "text-align-last: right", "text-indent: 14px", "text-transform: uppercase", "text-transform: capitalize", "text-shadow: 2px 3px 0 #d20", "white-space: nowrap", "white-space: pre", "white-space: pre-wrap; width: 90px", "text-wrap: nowrap",
      "overflow: hidden; white-space: nowrap; text-overflow: ellipsis; width: 60px", "display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1; overflow: hidden", "word-break: break-all; width: 34px", "overflow-wrap: anywhere; width: 30px", "font-variant: small-caps", "direction: rtl", "writing-mode: vertical-rl", "-webkit-text-stroke: 1px #d20", "text-emphasis: dot"),
    rule("vertical-align: middle", "& > * { display: inline-block } & > :nth-child(1) { height: 40px } & > :nth-child(2) { vertical-align: middle }"),
    rule("vertical-align: super", "& > * { display: inline-block } & > :nth-child(2) { vertical-align: super }"),
  ] },
  { title: "Fundo", drawings: [
    ...one("background: #0a7", "background-color: transparent", "background: linear-gradient(#d20, #02d)", "background: linear-gradient(45deg, #d20 20%, #02d 80%)", "background: linear-gradient(to right, #d20, #fff, #02d)", "background: repeating-linear-gradient(90deg, #d20 0 6px, #fff 6px 12px)", "background: radial-gradient(#d20, #02d)", "background: radial-gradient(circle at top left, #d20, #02d)", "background: conic-gradient(#d20, #02d)", "background: repeating-radial-gradient(#d20 0 5px, #fff 5px 10px)",
      "background: linear-gradient(#d20, #d20) no-repeat 5px 5px / 12px 9px", "background: linear-gradient(#d20, #d20) repeat-x 0 5px / 12px 9px", "background: linear-gradient(90deg, #d20, #fff) 0 0 / 10px 10px space", "background: linear-gradient(#d20, #d20) no-repeat 0 0 / 10px 50%, #02d", "background: linear-gradient(#d20, #02d) content-box; padding: 8px", "background-clip: content-box; padding: 8px", "background: linear-gradient(#d20, #02d); background-origin: content-box; padding: 9px; background-repeat: no-repeat",
      "background: linear-gradient(90deg, #d20, #fff); background-attachment: fixed", "background: linear-gradient(#d20, #02d), #0a7; background-blend-mode: multiply"),
    ...text("background: linear-gradient(90deg, #d20, #02d); background-clip: text; color: transparent"),
  ] },
  { title: "Efeitos", drawings: [
    ...one("box-shadow: 4px 6px 0 #d20", "box-shadow: 0 4px 10px rgba(0, 0, 0, 0.6)", "box-shadow: 0 0 0 5px #0a7", "box-shadow: inset 0 0 8px #000", "box-shadow: 3px 3px 0 #d20, -3px -3px 0 #02d", "filter: blur(3px)", "filter: brightness(0.5)", "filter: contrast(0.4)", "filter: grayscale(1)", "filter: hue-rotate(120deg)", "filter: invert(1)", "filter: opacity(0.4)", "filter: saturate(0.2)", "filter: sepia(1)", "filter: drop-shadow(4px 4px 0 #d20)",
      "clip-path: circle(12px)", "clip-path: inset(6px 10px round 4px)", "clip-path: polygon(50% 0, 100% 100%, 0 100%)", "mask-image: linear-gradient(#000, transparent)"),
    rule("backdrop-filter: blur(4px)", "& { background: linear-gradient(90deg, #d20 50%, #02d 50%) } & > :nth-child(1) { width: 80px; height: 40px; background: transparent; backdrop-filter: blur(4px) }"),
    rule("mix-blend-mode: multiply", "& > :nth-child(2) { mix-blend-mode: multiply; margin-top: -8px }"),
  ] },
  { title: "Transformação", drawings: one("transform: translate(12px, 8px)", "transform: translateX(50%)", "transform: rotate(20deg)", "transform: scale(1.4)", "transform: scale(0.5, 1.2)", "transform: skewX(20deg)", "transform: skew(10deg, 8deg)", "transform: matrix(1, 0.2, 0.1, 1, 5, 4)", "transform: rotate(30deg); transform-origin: top left", "transform: perspective(90px) rotateY(50deg)", "transform: rotateX(60deg)", "transform: translate3d(9px, 9px, 0)", "translate: 10px 6px", "rotate: 25deg", "scale: 1.3", "offset-path: path('M0 0 L40 20'); offset-distance: 50%") },
  { title: "Cores", drawings: one("background: red", "background: #0a7c", "background: rgb(200 40 10)", "background: rgba(200, 40, 10, 0.5)", "background: hsl(140 80% 40%)", "background: hwb(200 20% 10%)", "background: lab(50% 60 30)", "background: lch(50% 80 40)", "background: oklab(60% 0.1 0.1)", "background: oklch(60% 0.2 140)", "background: color(display-p3 0.2 0.7 0.3)", "background: color-mix(in srgb, #d20, #02d)", "background: color-mix(in oklch, #d20 30%, #02d)", "background: rgb(from #d20 r g 200)", "color: #0a7; background: currentColor", "background: light-dark(#d20, #02d)", "background: Highlight") },
  { title: "Valores", drawings: [
    rule("var(--cor)", "--cor: #d20; background: var(--cor)", "one"), rule("var(--falta, #0a7)", "background: var(--falta, #0a7)", "one"), rule("@property", "@property --largura { syntax: '<length>'; inherits: false; initial-value: 70px } & { width: var(--largura) }", "one"),
    rule("env(safe-area-inset-top, 12px)", "margin-top: env(nada, 12px)", "one"), rule("inherit", "& { border: 4px solid #d20 } & > * { border: inherit }"), rule("initial", "background: initial", "one"), rule("unset", "background: unset", "one"), rule("revert", "background: revert", "one"), rule("all: unset", "all: unset", "text"), rule("!important", "& { width: 80px !important } & { width: 10px }", "one"),
    ...one("width: round(47px, 10px)", "width: calc(10px * sin(90deg) + 50px)", "width: calc(sqrt(16) * 5px)", "width: abs(-70px)", "width: if(media(width > 1px): 80px; else: 10px)"),
    rule("attr(id)", "&::before { content: attr(class) }", "text"),
  ] },
  { title: "Seletores", drawings: [
    ...[["> filho", "& > div"], ["descendente", "& div"], ["+ vizinho", "& > div + div"], ["~ irmãos", "& > div ~ div"], ["*", "& > *"], [":first-child", "& > :first-child"], [":last-child", "& > :last-child"], [":nth-child(2n+1)", "& > :nth-child(2n+1)"], [":nth-child(2 of .b)", "& > :nth-child(2 of .b)"], [":nth-last-child(1)", "& > :nth-last-child(1)"], [":nth-of-type(2)", "& > :nth-of-type(2)"], [":first-of-type", "& > :first-of-type"], [":only-child", ".cell > &:only-child"], [":empty", "& > :empty"], [":not(:first-child)", "& > :not(:first-child)"],
      [":is(.a, .b)", "& > :is(.b)"], [":where(.b)", "& > :where(.b)"], [":has(.b)", "&:has(.b)"], [":root", ":root &"], ["[class]", "& > [class]"], ["[class~=\"b\"]", "& > [class~=\"b\"]"], ["[class^=\"b\"]", "& > [class^=\"b\"]"], ["[class*=\"b\"]", "& > [class*=\"b\"]"], ["[class=\"B\" i]", "& > [class=\"B\" i]"], [":dir(ltr)", "& > :dir(ltr)"], [":lang(pt)", "& > :not(:lang(pt))"]].map(([name, selector]) => rule(name!, `${selector} { background: #d20; height: 16px }`)),
    rule("::before", "&::before { content: 'antes '; color: #d20 }", "text"), rule("::after", "&::after { content: ' depois'; color: #d20 }", "text"), rule("::first-line", "&::first-line { color: #d20 }", "text"), rule("::first-letter", "&::first-letter { font-size: 26px }", "text"), rule("::marker", "& { display: list-item; margin-left: 20px } &::marker { color: #d20 }", "text"),
    rule("aninhado: & > div", "$ { & > div { background: #d20 } }"), rule("aninhado sem &", "$ { .b { background: #d20 } }"),
  ] },
  { title: "Regras com @", drawings: [
    ...["@media (min-width: 100px)", "@media (width >= 100px)", "@media (max-width: 100000px) and (orientation: portrait)", "@media not print", "@media (prefers-reduced-motion: no-preference)", "@supports (display: grid)", "@supports not (display: nada)", "@supports selector(:is(a))", "@layer base"].map((at) => rule(at, `${at} { & { background: #d20; outline: 3px solid #d20 } }`, "one")),
    rule("ordem de @layer", "@layer um, dois; @layer dois { & { outline: 4px solid #d20 } } @layer um { & { outline: 4px solid #02d } }", "one"),
    rule("@container (min-width: 50px)", ".cell { container-type: inline-size } @container (min-width: 50px) { & { background: #d20 } }", "one"), rule("@scope", "@scope (.cell) { & { background: #d20 } }", "one"),
    rule("@keyframes", "@keyframes parado { from { width: 80px } to { width: 80px } } & { animation: parado 1s infinite }", "one"), rule("animation-fill-mode: forwards", "@keyframes vai { to { width: 80px } } & { animation: vai 1ms forwards }", "one"),
    rule("@starting-style", "@starting-style { & { width: 5px } } & { width: 66px }", "one"),
  ] },
  { title: "Listas, tabelas e imagem", drawings: [
    rule("list-style: square", "& { padding-left: 20px } & > * { display: list-item; list-style: square }"), rule("counter()", "& { counter-reset: n } & > div { counter-increment: n; width: 40px } & > div::before { content: counter(n) }"),
    rule("border-collapse: collapse", "& { display: table; border-collapse: collapse } & > * { display: table-cell; border: 3px solid #000 }"), ...one("border-image: linear-gradient(#d20, #02d) 4; border-style: solid; border-width: 4px", "resize: both; overflow: auto"), ...boxes("content-visibility: hidden"),
  ] },
];

/** Each element with some words in it, or as it is used. */
export function elementDrawings(tags: readonly string[]): Drawing[] {
  const inside: Record<string, string> = {
    br: "One<br />two", hr: "<hr />", img: '<img alt="" src="green.png" width={40} height={20} />', input: '<input type="checkbox" />', picture: '<picture><img alt="" src="green.png" width={40} height={20} /></picture>', source: '<picture><source srcSet="green.png" /><img alt="" src="none.png" width={40} height={20} /></picture>',
    ul: "<ul><li>One</li><li>Two</li></ul>", ol: "<ol><li>One</li><li>Two</li></ol>", li: "<div><li>One</li></div>", dl: "<dl><dt>One</dt><dd>Two</dd></dl>", dt: "<dl><dt>One</dt></dl>", dd: "<dl><dd>Two</dd></dl>",
  };
  return tags.map((tag) => ({ name: `<${tag}>`, css: "", html: inside[tag] ?? `<${tag}>Words in it</${tag}>` }));
}
