export type SelectorCombinator =
  | "none"
  | "descendant"
  | "child"
  | "adjacent"
  | "general";
export type SelectorComponentType =
  | "universal"
  | "tag"
  | "id"
  | "class"
  | "pseudo-class"
  | "attribute"
  // `:is()`, `:where()` e `:not()` com lista/complexo: `group` guarda as alternativas
  // (cada uma e um seletor complexo casado CONTRA O MESMO no).
  | "group";

export type PseudoState =
  | "none"
  | "active"
  | "hover"
  | "focus"
  | "visited"
  | "checked"
  | "disabled"
  | "enabled"
  | "focus-visible"
  | "focus-within"
  | "placeholder-shown"
  // `:root` (sem pai) e `:empty` (sem filho nenhum, texto incluido).
  | "root"
  | "empty"
  // Estruturais: casam pela POSICAO do elemento entre os irmaos, nao por estado de
  // interacao. `nthA`/`nthB` do componente guardam o An+B (first/last/only ignoram).
  | "first-child"
  | "last-child"
  | "only-child"
  | "nth-child"
  | "nth-last-child";

export interface SelectorAttribute {
  name: string;
  value: string;
}

export interface SelectorNode {
  tagName: string;
  id: string;
  className: string;
  // Chave dos padroes do UA quando ela NAO e a tag: `<input type=checkbox|radio>` usa "input-checkbox" /
  // "input-radio" (padroes proprios: 13x13, margem, borda desenhada). Ausente = vale `tagName`. O `-plain`
  // do `appearance: none` e escolhido por quem consulta, com a folha na mao.
  defaultsName?: string;
  ancestorTagName?: string;
  ancestorId?: string;
  ancestorClassName?: string;
  attributes?: SelectorAttribute[];
  states?: string[];
  // Estado de interacao/conteudo como mascara de bits (`SELECTOR_STATE_*`). Quando
  // presente, e o que o casador consulta (`states` fica como forma legada por nome).
  stateBits?: number;
  // Identidade ESTAVEL do elemento entre reconstrucoes (`#id`, ou hash do caminho +
  // tag + posicao). So o runtime de interacao a le; o casador ignora.
  stateKey?: string;
  pathHash?: number;
  parent?: SelectorNode;
  previousSibling?: SelectorNode;
  nextSibling?: SelectorNode;
  // Posicao entre os irmaos ELEMENTO, base 0. Ausente: o matcher conta pela cadeia
  // `previousSibling` (correto, so mais lento).
  siblingIndex?: number;
  // Quantidade de filhos elemento DESTE no. E o que responde `:last-child`,
  // `:only-child` e `:nth-last-child` dos filhos (precisa olhar adiante, e a cadeia
  // `previousSibling` so olha para tras). Ausente = desconhecido: esses tres nao casam.
  childCount?: number;
  // `:empty`: o no nao tem NENHUM filho (elemento ou texto). Ausente = desconhecido: nao casa.
  empty?: boolean;
  // Ambiente de propriedades customizadas deste no (herdadas + proprias), id internado em
  // values/custom-properties.ts. Ausente = ainda nao calculado; 0 = vazio.
  customEnv?: number;
  // Memo da chave textual de contexto deste no (cache de estilo resolvido), calculada no maximo uma vez por
  // quadro e por mascara de posicao. So o runtime web a le/escreve; o casador ignora.
  contextKey?: string;
  contextKeyMask?: number;
  parentContextKey?: string;
  parentContextKeyMask?: number;
  // Chave completa do cache de estilo resolvido deste no e a epoca em que valeu (o runtime web a invalida quando
  // a folha, o cache persistente ou os `@media` ativos mudam). Como o no e reaproveitado entre quadros enquanto
  // seus insumos nao mudam, a chave textual deixa de ser remontada a cada reconstrucao.
  cacheKey?: string;
  cacheKeyEpoch?: number;
  // Posicao da entrada de `cacheKey` no vetor de chaves do cache de estilo resolvido (dica: so vale se a chave naquela posicao
  // ainda for `cacheKey`; o runtime web confere e, se nao for, faz a varredura de sempre). Evita varrer o vetor a cada preparo.
  cacheEntryIndex?: number;
  // "Este no dispoe os filhos em fluxo de bloco?" (display resolvido), memoizado na mesma epoca da chave de cache:
  // evita re-resolver a cascata do PAI a cada filho (cada resolucao e uma chamada de regras contada pelo quadro).
  blockFlow?: boolean;
  blockFlowEpoch?: number;
  // `align-items` deste no quando ele e um contêiner flex de eixo principal VERTICAL (coluna); undefined nos demais. O filho de
  // largura `auto` encolhe ao conteudo (CSS Flexbox §9.4) se o `align-self` efetivo nao for `stretch`. Vale na epoca de `blockFlowEpoch`.
  flexColumnItems?: string;
  flexColumnEpoch?: number;
  // `<picture>`: `srcset`/`src` da `<source>` escolhida (`media`/`type`), "" = nenhuma; o `<img>` filho le do seletor do pai.
  pictureSrcset?: string;
  // `UIElement.__ntui_seq` do elemento deste no (identidade estavel entre quadros). So o motor de
  // movimento (transicoes/animacoes) a le; o casador ignora.
  elementSeq?: number;
}

export interface SelectorComponent {
  type: SelectorComponentType;
  value: string;
  pseudoState: PseudoState;
  attributeOperator: string;
  attributeValue: string;
  // `:not(<simples>)`: o componente casa quando o simples NAO casa.
  negated: boolean;
  // An+B de `:nth-child` / `:nth-last-child`.
  nthA: number;
  nthB: number;
  // `[a=v i]`: comparacao sem distincao de caixa (flag `i`, ou atributo cujo valor o
  // HTML define como case-insensitive). `attributeValue` ja vem em minusculas nesse caso.
  attributeIgnoreCase: boolean;
  // Alternativas de `:is`/`:where`/`:not` (vazio nos demais componentes).
  group: SelectorPart[][];
  // Especificidade do grupo: `:is`/`:not` valem o MAIOR argumento, `:where` vale 0.
  groupSpecificity: number;
}

export interface SelectorPart {
  components: SelectorComponent[];
  combinator: SelectorCombinator;
}

export interface ParsedSelector {
  text: string;
  specificity: number;
  parts: SelectorPart[];
  simpleTagName: string;
  simpleId: string;
  simpleClassName: string;
  simpleUniversal: boolean;
  simpleSupported: boolean;
  // OR dos bits de posicao que o seletor consulta: 1 first, 2 last, 4 nth-child,
  // 8 nth-last-child. Quem guarda cache de estilo por elemento precisa saber, porque
  // dois elementos de mesma tag/classe passam a poder ter estilos diferentes.
  positionMask: number;
  // `false` = sintaxe INVALIDA: a regra inteira cai (como no navegador). Seletor valido
  // que apenas nao tem o que casar (pseudo-elemento, `:visited`) fica `true` com
  // componentes que nunca casam.
  valid: boolean;
  // OR dos bits `SELECTOR_STATE_*` que o seletor consulta, e so os do composto mais a
  // direita (`rightStateMask`): estado do PROPRIO elemento. O restante (`.a:hover .b`,
  // `:hover + .b`) e estado de CONTEXTO, que reestiliza outro elemento.
  stateMask: number;
  rightStateMask: number;
  // Nomes (minusculos) dos atributos que o seletor consulta.
  attributeNames: string[];
}

export interface ParsedKeywordValue {
  kind: "keyword";
  value: string;
}

export interface ParsedLengthValue {
  kind: "length";
  value: number;
  unit: string;
  numberValue: number;
  unitText: string;
}

export interface ParsedColorValue {
  kind: "color";
  r: number;
  g: number;
  b: number;
  a: number;
  text: string;
}

export interface ParsedNumberValue {
  kind: "number";
  value: number;
  numberValue: number;
}

export interface ParsedStringValue {
  kind: "string";
  value: string;
}

export interface ParsedListValue {
  kind: "list";
  items: ParsedScalarValue[];
}

export type ParsedScalarValue =
  | ParsedKeywordValue
  | ParsedLengthValue
  | ParsedColorValue
  | ParsedNumberValue
  | ParsedStringValue;

export type ParsedValue = ParsedScalarValue | ParsedListValue;

export interface Declaration {
  property: string;
  rawValue: string;
  value: ParsedValue;
  important: boolean;
}

// O que o compilador escreveu no lugar do texto da folha: numeros como texto, com as palavras e as fracoes em tabelas.
export interface ReadyCells { text: string; words: string[]; numbers: number[] }

export interface StyleRule {
  kind: "style-rule";
  selectors: ParsedSelector[];
  // As declaracoes como foram escritas: `parseDeclarationSet` as le quando a regra casa pela primeira vez, porque uma tela usa uma
  // fracao da folha. Na folha que o compilador ja leu, elas estao em `ready`, a partir de `at`, e `body` e vazio.
  body: string;
  ready: ReadyCells | undefined;
  at: number;
  order: number;
  // `@layer`: 0 = fora de camada, a mais forte; -1 = a ultima camada, e assim para tras.
  layer: number;
  // Indice em `Stylesheet.mediaConditions` do bloco `@media` que contem a regra, ou -1.
  mediaId: number;
}

export interface FontFaceSource {
  kind: "url";
  url: string;
  format?: string;
}

export interface FontFaceRule {
  kind: "font-face";
  family: string;
  sources: FontFaceSource[];
  weight: number;
  style: "normal" | "italic" | "oblique";
  order: number;
}

// Um bloco de `@keyframes`: o deslocamento (0..1) e as declaracoes do bloco (atalhos ja derivados em
// longhands). `timing` e o `animation-timing-function` escrito no bloco (vale para o trecho que PARTE
// dele), "" quando nao ha.
export interface KeyframeStop {
  offset: number;
  declarations: Declaration[];
  timing: string;
}

// `@keyframes <name>`: os blocos em ordem crescente de `offset` (estavel entre iguais).
export interface KeyframesRule {
  name: string;
  stops: KeyframeStop[];
}

export interface Stylesheet {
  // Pode ter transicao ou animacao (pergunta feita ao texto: as declaracoes so sao lidas quando a regra casa).
  moves: boolean;
  rules: StyleRule[];
  fontFaces: FontFaceRule[];
  // `@keyframes` da folha (a ultima regra de mesmo nome vence na leitura).
  keyframes: KeyframesRule[];
  positionMask: number;
  // Uniao dos `ParsedSelector.stateMask`/`rightStateMask` das regras.
  stateMask: number;
  rightStateMask: number;
  // Atributos que alguma regra consulta (sem repeticao); vazio = nenhum seletor de atributo.
  attributeNames: string[];
  // Um item por bloco `@media` (aninhado inclusive). `StyleRule.mediaId` indexa aqui.
  mediaConditions: MediaCondition[];
}

// Condicao de um bloco `@media`: a lista de consultas do bloco e o bloco que o contem
// (-1 = nenhum). O bloco vale quando o pai vale E alguma consulta da lista vale.
export interface MediaCondition {
  queries: MediaQuery[];
  parent: number;
}

// `[not|only]? <tipo> [and <condicao>]?` ou so `<condicao>`.
export interface MediaQuery {
  negated: boolean;
  // "all" | "screen" | "print" | outro (nunca vale).
  mediaType: string;
  // Raiz da arvore de condicao; undefined = sem condicao (so o tipo).
  root: MediaNode | undefined;
}

// Arvore booleana de recursos de midia (Media Queries 4). Resultado de tres valores
// na avaliacao: falso, verdadeiro, desconhecido (recurso que o motor nao conhece).
export interface MediaNode {
  kind: "feature" | "and" | "or" | "not" | "unknown";
  children: MediaNode[];
  feature: string;
  // Limites numericos em px (`width`/`height`).
  hasMin: boolean;
  min: number;
  minInclusive: boolean;
  hasMax: boolean;
  max: number;
  maxInclusive: boolean;
  // `(width)` sem valor: contexto booleano.
  booleanContext: boolean;
  // Valor por palavra: `orientation: portrait`, `prefers-color-scheme: dark`.
  ident: string;
}

export interface MediaEnvironment {
  width: number;
  height: number;
  // "light" | "dark"
  colorScheme: string;
  // "no-preference" (padrao) | "reduce": `prefers-reduced-motion` (o host informa a preferencia de acessibilidade).
  reducedMotion?: string;
}

export type DefaultParsedValues = Record<string, ParsedValue> & {
  display?: ParsedValue;
  "box-sizing"?: ParsedValue;
  overflow?: ParsedValue;
  "overflow-x"?: ParsedValue;
  "overflow-y"?: ParsedValue;
  "overflow-clip-margin"?: ParsedValue;
  "scroll-behavior"?: ParsedValue;
  "overscroll-behavior"?: ParsedValue;
  "overscroll-behavior-x"?: ParsedValue;
  "overscroll-behavior-y"?: ParsedValue;
  "scrollbar-color"?: ParsedValue;
  "scrollbar-width"?: ParsedValue;
  "scrollbar-gutter"?: ParsedValue;
  "scroll-snap-type"?: ParsedValue;
  "scroll-snap-align"?: ParsedValue;
  "scroll-snap-stop"?: ParsedValue;
  color?: ParsedValue;
  "background-color"?: ParsedValue;
  opacity?: ParsedValue;
  font?: ParsedValue;
  "font-family"?: ParsedValue;
  "font-size"?: ParsedValue;
  "font-weight"?: ParsedValue;
  "font-style"?: ParsedValue;
  "font-stretch"?: ParsedValue;
  "font-width"?: ParsedValue;
  "font-size-adjust"?: ParsedValue;
  "font-kerning"?: ParsedValue;
  "font-variant"?: ParsedValue;
  "font-variant-ligatures"?: ParsedValue;
  "font-variant-caps"?: ParsedValue;
  "font-variant-numeric"?: ParsedValue;
  "font-variant-east-asian"?: ParsedValue;
  "font-variant-position"?: ParsedValue;
  "font-variant-alternates"?: ParsedValue;
  "font-feature-settings"?: ParsedValue;
  "font-variation-settings"?: ParsedValue;
  "font-synthesis"?: ParsedValue;
  "font-synthesis-weight"?: ParsedValue;
  "font-synthesis-style"?: ParsedValue;
  "font-synthesis-small-caps"?: ParsedValue;
  "font-synthesis-position"?: ParsedValue;
  "font-optical-sizing"?: ParsedValue;
  "line-height"?: ParsedValue;
  "text-align"?: ParsedValue;
  "text-align-last"?: ParsedValue;
  "text-transform"?: ParsedValue;
  "white-space"?: ParsedValue;
  "white-space-collapse"?: ParsedValue;
  "white-space-trim"?: ParsedValue;
  "text-wrap"?: ParsedValue;
  "text-wrap-mode"?: ParsedValue;
  "text-wrap-style"?: ParsedValue;
  "overflow-wrap"?: ParsedValue;
  "word-wrap"?: ParsedValue;
  "word-break"?: ParsedValue;
  "line-break"?: ParsedValue;
  hyphens?: ParsedValue;
  "tab-size"?: ParsedValue;
  "letter-spacing"?: ParsedValue;
  "word-spacing"?: ParsedValue;
  "text-indent"?: ParsedValue;
  "text-decoration"?: ParsedValue;
  "text-decoration-line"?: ParsedValue;
  "text-decoration-style"?: ParsedValue;
  "text-decoration-color"?: ParsedValue;
  "text-decoration-thickness"?: ParsedValue;
  "text-underline-offset"?: ParsedValue;
  "text-underline-position"?: ParsedValue;
  "text-decoration-skip-ink"?: ParsedValue;
  "text-shadow"?: ParsedValue;
  direction?: ParsedValue;
  "unicode-bidi"?: ParsedValue;
  "writing-mode"?: ParsedValue;
  "text-orientation"?: ParsedValue;
  width?: ParsedValue;
  height?: ParsedValue;
  "min-width"?: ParsedValue;
  "min-height"?: ParsedValue;
  "max-width"?: ParsedValue;
  "max-height"?: ParsedValue;
  padding?: ParsedValue;
  "padding-top"?: ParsedValue;
  "padding-right"?: ParsedValue;
  "padding-bottom"?: ParsedValue;
  "padding-left"?: ParsedValue;
  "scroll-padding"?: ParsedValue;
  "scroll-padding-top"?: ParsedValue;
  "scroll-padding-right"?: ParsedValue;
  "scroll-padding-bottom"?: ParsedValue;
  "scroll-padding-left"?: ParsedValue;
  margin?: ParsedValue;
  "margin-top"?: ParsedValue;
  "margin-right"?: ParsedValue;
  "margin-bottom"?: ParsedValue;
  "margin-left"?: ParsedValue;
  "scroll-margin"?: ParsedValue;
  "scroll-margin-top"?: ParsedValue;
  "scroll-margin-right"?: ParsedValue;
  "scroll-margin-bottom"?: ParsedValue;
  "scroll-margin-left"?: ParsedValue;
  gap?: ParsedValue;
  "row-gap"?: ParsedValue;
  "column-gap"?: ParsedValue;
  "border-width"?: ParsedValue;
  "border-top-width"?: ParsedValue;
  "border-right-width"?: ParsedValue;
  "border-bottom-width"?: ParsedValue;
  "border-left-width"?: ParsedValue;
  "border-color"?: ParsedValue;
  "border-top-color"?: ParsedValue;
  "border-right-color"?: ParsedValue;
  "border-bottom-color"?: ParsedValue;
  "border-left-color"?: ParsedValue;
  "border-style"?: ParsedValue;
  "border-top-style"?: ParsedValue;
  "border-right-style"?: ParsedValue;
  "border-bottom-style"?: ParsedValue;
  "border-left-style"?: ParsedValue;
  "border-radius"?: ParsedValue;
  "border-top-left-radius"?: ParsedValue;
  "border-top-right-radius"?: ParsedValue;
  "border-bottom-right-radius"?: ParsedValue;
  "border-bottom-left-radius"?: ParsedValue;
  "border-image-source"?: ParsedValue;
  "border-image-slice"?: ParsedValue;
  "border-image-width"?: ParsedValue;
  "border-image-outset"?: ParsedValue;
  "border-image-repeat"?: ParsedValue;
  flex?: ParsedValue;
  "flex-grow"?: ParsedValue;
  "flex-shrink"?: ParsedValue;
  "flex-basis"?: ParsedValue;
  "flex-direction"?: ParsedValue;
  "flex-wrap"?: ParsedValue;
  "flex-flow"?: ParsedValue;
  "justify-content"?: ParsedValue;
  "align-items"?: ParsedValue;
  "align-self"?: ParsedValue;
  "align-content"?: ParsedValue;
  order?: ParsedValue;
};
