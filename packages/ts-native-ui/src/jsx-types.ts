import type { InlineStyle } from "./inline-style.ts";
import type {
  UIAnimationEventHandler, UICheckedEventHandler, UIEventHandler, UIFieldEventHandler, UIImageEventHandler, UILayoutEventHandler, UIPointerInputHandler, UIScrollEventHandler, UICloseHandler, UIToggleHandler, UITransitionEventHandler,
} from "./events.ts";
import type { UINode } from "./nodes.ts";
import type { ReactiveScalar, Signal } from "./signals.ts";

/**
 * TIPOS DE JSX do ts-native-ui — a UNICA fonte de verdade.
 *
 * O vocabulario de props espelha o que o motor le (`UIProps` em `nodes.ts`). Estilos inline entram na cascata da cena.
 * `jsx-runtime.ts` instala estes tipos no namespace global `JSX`, de modo que qualquer
 * app que importe `ts-native-ui/jsx-runtime` os recebe sem arquivo de ambiente.
 */

/** Escalar de texto aceito por `id`, `className`, `value`...: valor direto ou Signal dele. */
export type UIScalarProp = ReactiveScalar | Signal<ReactiveScalar>;

/**
 * Filho aceito pelo runtime (`childrenOf`): nulo, indefinido e booleano sao
 * descartados e arrays aninham em qualquer profundidade. E por isso que `{ok ? <a/> : null}`
 * ao lado de outro filho (que o TS agrupa num array) precisa tipar.
 */
export type UIChild = UINode | null | undefined | boolean | UIChild[];
export type UIChildren = UIChild;

/** Chave de reconciliacao (`key={...}`), tratada pelo JSX e nao entregue como prop. */
export type UIJsxKey = string | number | null | undefined;

/** Props que todo elemento intrinseco aceita. */
export interface UIBaseAttributes {
  autoFocus?: boolean;
  // `JSX.IntrinsicAttributes` so vale para componentes: sem isto `<div key={...}>` numa lista nao tipa.
  key?: UIJsxKey;
  style?: InlineStyle;
  children?: UIChildren;
  // Texto do elemento quando nao ha filhos (de qualquer elemento, nao so de campo).
  value?: UIScalarProp;
  id?: UIScalarProp;
  className?: UIScalarProp;
  /** Fora da tela e sem ocupar lugar: `display: none`, que o CSS do app pode mudar. */
  hidden?: boolean;
  /** Recebe o foco, pelo Tab e pelo clique, seja qual for a tag: `0` na ordem da pagina, `>= 1` antes dos demais, `-1` so pelo clique. */
  tabIndex?: number;
  onFocus?: UIEventHandler;
  onBlur?: UIEventHandler;
  // A classe que o elemento ganha quando sai da tela: ele fica, sem receber toque, ate a animacao ou transicao dela acabar. So para o que esta fora do fluxo (`absolute`, `fixed`).
  leaveClassName?: string;
  onClick?: UIEventHandler;
  onPress?: UIEventHandler;
  onPointerDown?: UIPointerInputHandler;
  onPointerMove?: UIPointerInputHandler;
  onPointerUp?: UIPointerInputHandler;
  onPointerCancel?: UIPointerInputHandler;
  onScroll?: UIScrollEventHandler;
  onLayout?: UILayoutEventHandler;
  // CSS Transitions 1 / Animations 1: entregues depois do quadro que mostra o valor (ver `UITransitionEvent`).
  onTransitionRun?: UITransitionEventHandler;
  onTransitionStart?: UITransitionEventHandler;
  onTransitionEnd?: UITransitionEventHandler;
  onTransitionCancel?: UITransitionEventHandler;
  onAnimationStart?: UIAnimationEventHandler;
  onAnimationIteration?: UIAnimationEventHandler;
  onAnimationEnd?: UIAnimationEventHandler;
  onAnimationCancel?: UIAnimationEventHandler;
}

/**
 * Valores de `type` que fazem do `<input>` um CAMPO DE TEXTO. O conjunto e fechado de proposito: e ele que
 * separa `UIInputAttributes` de `UICheckableAttributes` na uniao discriminada por `type`, e e por isso que
 * `onChange` de um `<input type="checkbox">` recebe `UICheckedEvent` (com `event.target.checked`) sem
 * nenhuma anotacao no app.
 */
export type UITextInputType = "text" | "password" | "email" | "number" | "search" | "tel" | "url";

/** O que o campo pede ao teclado do sistema, com os nomes do HTML. Hoje so o iOS le; nos outros sistemas nao muda nada (KNOWN_ISSUES 546). */
export interface UIKeyboardAttributes {
  /** As teclas que aparecem. Sem ele, as do `type`; com `none`, o teclado nao abre. */
  inputMode?: "none" | "text" | "decimal" | "numeric" | "tel" | "search" | "email" | "url";
  /** O que a tecla Enter diz. O que ela faz e do app, no `onSubmit`. */
  enterKeyHint?: "enter" | "done" | "go" | "next" | "previous" | "search" | "send";
  autoCapitalize?: "off" | "none" | "on" | "sentences" | "words" | "characters";
  /** De que dado o campo e, para o sistema oferecer o que ja sabe: `username`, `current-password`, `one-time-code`, `email`, `tel`... */
  autoComplete?: string;
  autoCorrect?: "on" | "off";
  spellCheck?: boolean;
}

/** `<input>`: campo de texto. `onInput` a cada mudanca; `onChange` ao perder o foco mudado. O texto vem em `event.target.value`. */
export interface UIInputAttributes extends UIBaseAttributes, UIKeyboardAttributes {
  placeholder?: UIScalarProp;
  /** O texto com que o campo começa, quando não há `value`. */
  defaultValue?: UIScalarProp;
  /** O id de um `<datalist>`: as `<option>` dele aparecem sob o campo, filtradas pelo que se escreve. */
  list?: string;
  type?: UITextInputType;
  maxLength?: number;
  /** No `type="number"`: as setas para cima e para baixo do teclado andam de `step` em `step` (1), entre `min` e `max`. Nada mais os lê: o que se digita não é conferido. */
  min?: UIScalarProp;
  max?: UIScalarProp;
  step?: UIScalarProp;
  minLength?: UIRefused<"minLength is not checked: test value.length in onInput or onChange">;
  required?: UIRefused<"required is not checked: test the value before sending, in onSubmit">;
  pattern?: UIRefused<"pattern is not checked: test the value with a RegExp in onInput or onChange">;
  readOnly?: boolean;
  disabled?: boolean;
  onInput?: UIFieldEventHandler;
  onChange?: UIFieldEventHandler;
  /** Enter neste campo. Para o formulario inteiro, `onSubmit` no `<form>`. */
  onSubmit?: UIFieldEventHandler;
}

/**
 * `<textarea>`: campo de varias linhas. `value` e controlado como o do `<input>`; sem ele o texto comeca em `defaultValue`, ou no que
 * vem escrito dentro. `rows` (2) e `cols` (20) dao o tamanho que o CSS nao disser. Enter insere uma linha.
 */
export interface UITextAreaAttributes extends UIBaseAttributes, UIKeyboardAttributes {
  placeholder?: UIScalarProp;
  defaultValue?: UIScalarProp;
  rows?: number;
  cols?: number;
  maxLength?: number;
  minLength?: UIRefused<"minLength is not checked: test value.length in onInput or onChange">;
  required?: UIRefused<"required is not checked: test the value before sending, in onSubmit">;
  readOnly?: boolean;
  disabled?: boolean;
  onInput?: UIFieldEventHandler;
  onChange?: UIFieldEventHandler;
}

/**
 * `<select>`: mostra a opcao escolhida e abre a lista das `<option>`, por cima da pagina. `value` e controlado como o do `<input>`; sem ele a
 * escolha comeca em `defaultValue`, na `<option selected>` ou na primeira. `onInput` e `onChange` quando a pessoa escolhe outra, com `event.target.value`.
 */
export interface UISelectAttributes extends UIBaseAttributes {
  defaultValue?: UIScalarProp;
  disabled?: boolean;
  onInput?: UIFieldEventHandler;
  onChange?: UIFieldEventHandler;
  multiple?: UIRefused<"one option is chosen at a time: use a list of checkboxes">;
  size?: UIRefused<"a <select> is one line: use a list of buttons for a list that stays open">;
  required?: UIRefused<"required is not checked: test the value before sending, in onSubmit">;
}

/** `<option>` de um `<select>`. O valor e o `value` ou, sem ele, o texto; o texto mostrado e o `label` ou o que esta escrito dentro. */
export interface UIOptionAttributes extends UIBaseAttributes {
  label?: UIScalarProp;
  selected?: boolean;
  disabled?: boolean;
}

/** `<optgroup>`: um titulo sobre um grupo de opcoes; `disabled` desliga todas. */
export interface UIOptGroupAttributes extends UIBaseAttributes {
  label: UIScalarProp;
  disabled?: boolean;
}

/**
 * `<input type="checkbox">` e `<input type="radio">`.
 *
 * - `checked`: CONTROLADO (um boolean ou um Signal<boolean>); com ele presente o valor mostrado e sempre o da
 *   prop e o app atualiza o seu estado em `onChange`. Sem ele o controle e NAO CONTROLADO: o estado vive no
 *   runtime, comeca em `defaultChecked` e o clique o alterna.
 * - `name`: agrupa radios dentro da mesma cena (marcar um desmarca os outros do grupo).
 * - `onInput` e `onChange` disparam juntos, ao alternar por clique, toque, tecla espaco ou `<label>`.
 */
export interface UICheckableAttributes extends UIBaseAttributes {
  type: "checkbox" | "radio";
  checked?: UIScalarProp;
  defaultChecked?: boolean;
  name?: string;
  disabled?: boolean;
  onInput?: UICheckedEventHandler;
  onChange?: UICheckedEventHandler;
}

/**
 * `<input type="date">` e `type="time"`: escreve-se parte por parte, no formato do idioma, ou escolhe-se no calendário e na lista de horas. O valor,
 * `min` e `max` são os da norma: `AAAA-MM-DD` e `HH:MM`. `onInput` e `onChange` quando o valor muda, com `event.target.value`.
 */
export interface UIDateInputAttributes extends UIBaseAttributes {
  type: "date" | "time";
  defaultValue?: UIScalarProp;
  min?: UIScalarProp;
  max?: UIScalarProp;
  name?: string;
  step?: UIRefused<"step is not read on a date or time field: the keyboard walks one by one">;
  required?: UIRefused<"required is not checked: test the value before sending, in onSubmit">;
  readOnly?: boolean;
  disabled?: boolean;
  onInput?: UIFieldEventHandler;
  onChange?: UIFieldEventHandler;
}

/** `<label>`: encaminha o clique ao controle de `htmlFor` (um id) ou ao primeiro controle aninhado. */
export interface UILabelAttributes extends UIBaseAttributes {
  htmlFor?: string;
}

/** Atributos de `<img>` e `<source>`, lidos como texto pelo runtime. */
export interface UIImageAttributes extends UIBaseAttributes {
  src?: string;
  alt?: string;
  srcset?: string;
  srcSet?: string;
  sizes?: string;
  width?: string | number;
  height?: string | number;
  loading?: string;
  decoding?: string;
  crossorigin?: string;
  crossOrigin?: string;
  referrerpolicy?: string;
  referrerPolicy?: string;
  fetchpriority?: string;
  fetchPriority?: string;
  media?: string;
  type?: string;
  onLoad?: UIImageEventHandler;
  onError?: UIImageEventHandler;
}

/** Escalar de atributo SVG: texto ou numero (`strokeWidth={2}`). Sinal NAO e aceito: o desenho e lido uma vez, na montagem. */
export type UISvgScalar = string | number;

/** Atributos de apresentacao SVG, herdados pelos filhos (`<svg fill="none" stroke="currentColor">`). */
export interface UISvgPresentationAttributes {
  fill?: string;
  stroke?: string;
  strokeWidth?: UISvgScalar;
  strokeLinecap?: "butt" | "round" | "square";
  strokeLinejoin?: "miter" | "round" | "bevel";
  strokeMiterlimit?: UISvgScalar;
  fillRule?: "nonzero" | "evenodd";
  opacity?: UISvgScalar;
  fillOpacity?: UISvgScalar;
  strokeOpacity?: UISvgScalar;
  strokeDasharray?: UISvgScalar;
  strokeDashoffset?: UISvgScalar;
  /** How long the line is said to be, for the dashes. */
  pathLength?: UISvgScalar;
  // The same, as SVG writes them.
  "stroke-dasharray"?: UISvgScalar;
  "stroke-dashoffset"?: UISvgScalar;
  "stroke-width"?: UISvgScalar;
  "stroke-linecap"?: "butt" | "round" | "square";
  "stroke-linejoin"?: "miter" | "round" | "bevel";
  "stroke-miterlimit"?: UISvgScalar;
  "fill-rule"?: "nonzero" | "evenodd";
  "fill-opacity"?: UISvgScalar;
  "stroke-opacity"?: UISvgScalar;
  transform?: string;
}

/** `<svg>`: UMA caixa substituida (como `<img>`). Os filhos (`path`, `rect`, ...) nao viram caixas: formam o documento. */
export interface UISvgAttributes extends UIBaseAttributes, UISvgPresentationAttributes {
  width?: UISvgScalar;
  height?: UISvgScalar;
  viewBox?: string;
  preserveAspectRatio?: string;
  // Aceito e ignorado (copiar um icone de uma biblioteca nao deve exigir apagar o atributo).
  xmlns?: string;
}

export interface UISvgGroupAttributes extends UIBaseAttributes, UISvgPresentationAttributes {}

export interface UISvgPathAttributes extends UIBaseAttributes, UISvgPresentationAttributes {
  d?: string;
}

export interface UISvgRectAttributes extends UIBaseAttributes, UISvgPresentationAttributes {
  x?: UISvgScalar;
  y?: UISvgScalar;
  width?: UISvgScalar;
  height?: UISvgScalar;
  rx?: UISvgScalar;
  ry?: UISvgScalar;
}

export interface UISvgCircleAttributes extends UIBaseAttributes, UISvgPresentationAttributes {
  cx?: UISvgScalar;
  cy?: UISvgScalar;
  r?: UISvgScalar;
}

export interface UISvgEllipseAttributes extends UIBaseAttributes, UISvgPresentationAttributes {
  cx?: UISvgScalar;
  cy?: UISvgScalar;
  rx?: UISvgScalar;
  ry?: UISvgScalar;
}

export interface UISvgLineAttributes extends UIBaseAttributes, UISvgPresentationAttributes {
  x1?: UISvgScalar;
  y1?: UISvgScalar;
  x2?: UISvgScalar;
  y2?: UISvgScalar;
}

export interface UISvgPolyAttributes extends UIBaseAttributes, UISvgPresentationAttributes {
  points?: string;
}

/** `<button>`: desabilitado nao recebe toque e casa com `:disabled`. */
export interface UIButtonAttributes extends UIBaseAttributes {
  disabled?: boolean;
  /** Dentro de um `<form>`, o botao o envia (`submit`, o default do HTML), a menos que diga `button`. */
  type?: "submit" | "button" | "reset";
}

/** `<fieldset>`: com `disabled`, os controles de dentro nao recebem toque nem foco e casam com `:disabled`. */
export interface UIFieldsetAttributes extends UIBaseAttributes {
  disabled?: boolean;
}

/** `<form>`: `onSubmit` no clique de um botao que envia e no Enter de um campo, como no HTML. O motor nao navega. */
export interface UIFormAttributes extends UIBaseAttributes {
  onSubmit?: UIEventHandler;
}

/**
 * `<a>`: com `href`, um clique (ou Enter, com o foco) vai para o endereco, depois do `onClick` do app: um caminho e uma pagina do app
 * (`push`), e `http`, `https`, `mailto`, `tel` e `sms` abrem no aplicativo que a pessoa usa para isso.
 */
export interface UILinkAttributes extends UIBaseAttributes {
  href?: UIScalarProp;
}

/** `<progress>`: quanto falta, de 0 a `max` (1 quando nao se diz). O `value` e obrigatorio: a barra que anda sem dizer quanto nao existe ainda. */
export interface UIProgressAttributes extends UIBaseAttributes {
  value: number | Signal<number>;
  max?: number;
}

/** `<meter>`: uma medida entre `min` e `max`; `low`, `high` e `optimum` dizem se ela e boa (verde), aceitavel (amarela) ou ruim (vermelha). */
export interface UIMeterAttributes extends UIBaseAttributes {
  value: number | Signal<number>;
  min?: number;
  max?: number;
  low?: number;
  high?: number;
  optimum?: number;
}

/**
 * `<details>`: o que vem depois do `<summary>` so aparece com ele aberto. Quem usa abre e fecha com o clique, o Enter ou o espaco no `<summary>`, e
 * `onToggle` conta; `open` diz como ele comeca, e muda de novo o que a pessoa fez quando o app passa a dizer outra coisa.
 */
export interface UIDetailsAttributes extends UIBaseAttributes {
  open?: boolean;
  onToggle?: UIToggleHandler;
}

/** `<dialog>`: so aparece com `open`, fora do fluxo e no meio da largura, como `<dialog open>` no HTML. */
export interface UIPlainDialogAttributes extends UIBaseAttributes {
  open?: boolean;
  modal?: false;
}
/**
 * `<dialog open modal>`: o que o `showModal()` do navegador faz. Fica no meio da janela, sobre tudo e com o `::backdrop` atras; enquanto esta
 * aberto, a pagina nao recebe toque, mouse, rolagem nem foco. Quem fecha e o app: `onClose` so pede.
 */
export interface UIModalDialogAttributes extends UIBaseAttributes {
  open?: boolean;
  modal: boolean;
  onClose?: UICloseHandler;
  /** Abriu ou fechou. Escrever a pagina de novo com ele aberto nao conta. */
  onToggle?: UIToggleHandler;
  /** O que pede para fechar: `"closerequest"` (o padrao) e o Esc e o voltar do sistema; `"any"`, tambem o clique fora; `"none"`, nada. */
  closedBy?: "any" | "closerequest" | "none";
}
export type UIDialogAttributes = UIPlainDialogAttributes | UIModalDialogAttributes;

/** `<abbr>`. The `title` draws the dotted underline and is read by `[title]` and `attr(title)`: there is no tooltip. */
export interface UIAbbrAttributes extends UIBaseAttributes {
  title?: string;
}
/** `<time>`. The `dateTime` is read by `[datetime]` and `attr(datetime)`, and shows nothing by itself. */
export interface UITimeAttributes extends UIBaseAttributes {
  dateTime?: string;
}
/** `<ol>`: numbers its items from `start`, backwards with `reversed`, with what `type` asks for. CSS `list-style-type` wins over `type`. */
export interface UIOrderedListAttributes extends UIBaseAttributes {
  start?: number;
  reversed?: boolean;
  type?: "1" | "a" | "A" | "i" | "I";
}
/** `<li>`: in an `<ol>`, `value` is its number, and the next ones go on from it. It is not text that shows. */
export type UIListItemAttributes = Omit<UIBaseAttributes, "value"> & {
  value?: number | Signal<number>;
  type?: "1" | "a" | "A" | "i" | "I" | "disc" | "circle" | "square";
};
/** `<td>` and `<th>`. */
export interface UITableCellAttributes extends UIBaseAttributes {
  // How many columns and rows it goes over. 0 rows: all those left in its group.
  colSpan?: number;
  rowSpan?: number;
}
export interface UITableColumnAttributes extends UIBaseAttributes {
  // How many columns it is about.
  span?: number;
}
/** What is not built. The name of the property is what the compiler says when a page writes the element: what to use in its place. */
export type UIRefused<Instead extends string> = { children?: UIChildren } & { [K in Instead]: never };

export interface UIIntrinsicElements {
  div: UIBaseAttributes;
  span: UIBaseAttributes;
  // Quebra de linha forcada dentro de uma corrida inline.
  br: UIBaseAttributes;
  // Lugar onde a linha pode quebrar, sem mostrar nada.
  wbr: UIBaseAttributes;
  section: UIBaseAttributes;
  // Sem entrada em tag-defaults.ts: o runtime as trata como caixa generica (baseDefaultValues),
  // igual a `section`. Props de contêiner = as de `div`.
  main: UIBaseAttributes;
  article: UIBaseAttributes;
  button: UIButtonAttributes;
  h1: UIBaseAttributes;
  h2: UIBaseAttributes;
  h3: UIBaseAttributes;
  h4: UIBaseAttributes;
  h5: UIBaseAttributes;
  h6: UIBaseAttributes;
  input: UIInputAttributes | UICheckableAttributes | UIDateInputAttributes;
  label: UILabelAttributes;
  img: UIImageAttributes;
  source: UIImageAttributes;
  picture: UIBaseAttributes;
  svg: UISvgAttributes;
  g: UISvgGroupAttributes;
  path: UISvgPathAttributes;
  rect: UISvgRectAttributes;
  circle: UISvgCircleAttributes;
  ellipse: UISvgEllipseAttributes;
  line: UISvgLineAttributes;
  polyline: UISvgPolyAttributes;
  polygon: UISvgPolyAttributes;
  // Elementos HTML padrao: a folha de UA (tag-defaults.ts) da display, margem, fonte e caixa de cada um.
  header: UIBaseAttributes;
  footer: UIBaseAttributes;
  nav: UIBaseAttributes;
  aside: UIBaseAttributes;
  address: UIBaseAttributes;
  p: UIBaseAttributes;
  pre: UIBaseAttributes;
  blockquote: UIBaseAttributes;
  figure: UIBaseAttributes;
  figcaption: UIBaseAttributes;
  details: UIDetailsAttributes;
  summary: UIBaseAttributes;
  dialog: UIDialogAttributes;
  a: UILinkAttributes;
  progress: UIProgressAttributes;
  meter: UIMeterAttributes;
  form: UIFormAttributes;
  fieldset: UIFieldsetAttributes;
  ul: UIBaseAttributes;
  ol: UIOrderedListAttributes;
  li: UIListItemAttributes;
  dl: UIBaseAttributes;
  dt: UIBaseAttributes;
  dd: UIBaseAttributes;
  hr: UIBaseAttributes;
  b: UIBaseAttributes;
  strong: UIBaseAttributes;
  em: UIBaseAttributes;
  i: UIBaseAttributes;
  small: UIBaseAttributes;
  u: UIBaseAttributes;
  ins: UIBaseAttributes;
  s: UIBaseAttributes;
  strike: UIBaseAttributes;
  del: UIBaseAttributes;
  mark: UIBaseAttributes;
  sub: UIBaseAttributes;
  sup: UIBaseAttributes;
  code: UIBaseAttributes;
  kbd: UIBaseAttributes;
  samp: UIBaseAttributes;
  cite: UIBaseAttributes;
  var: UIBaseAttributes;
  dfn: UIBaseAttributes;
  textarea: UITextAreaAttributes;
  select: UISelectAttributes;
  abbr: UIAbbrAttributes;
  bdi: UIBaseAttributes;
  data: UIBaseAttributes;
  time: UITimeAttributes;
  q: UIBaseAttributes;
  output: UIBaseAttributes;
  hgroup: UIBaseAttributes;
  menu: UIBaseAttributes;
  search: UIBaseAttributes;
  // Tables.
  table: UIBaseAttributes;
  caption: UIBaseAttributes;
  colgroup: UITableColumnAttributes;
  col: UITableColumnAttributes;
  thead: UIBaseAttributes;
  tbody: UIBaseAttributes;
  tfoot: UIBaseAttributes;
  tr: UIBaseAttributes;
  th: UITableCellAttributes;
  td: UITableCellAttributes;
  // Not built. A page that writes one does not compile, and the message says what to use.
  ruby: UIRefused<"<ruby> is not built: write the reading in a <span> beside the text, or above it in a flex column">;
  canvas: UIRefused<"<canvas> is not built: use <svg>, or <NativeView> for what the system draws">;
  audio: UIRefused<"<audio> is not built: use <NativeView> with the player of the system">;
  video: UIRefused<"<video> is not built: use <NativeView> with the player of the system">;
  /** The title of a `<fieldset>`: as its first child, it sits on the top border, which opens behind it. */
  legend: UIBaseAttributes;
  // Da lista de um <select>.
  optgroup: UIOptGroupAttributes;
  /** `<datalist>`: as sugestões do `<input>` que o nomeia em `list`; não aparece na página. */
  datalist: UIBaseAttributes;
  option: UIOptionAttributes;
}
