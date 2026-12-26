import { console } from "native:console";
import { matchesSelector, parse, parseDeclarationBlock, parseSelector, type SelectorNode } from "@meedwire/ts-native-ui-css";

// Contrato do motor de seletores do pacote css, sem cena: parser N-partes, compostos,
// combinadores (`>` `+` `~` e descendente), pseudo-classes estruturais, `:not`,
// especificidade, classe case-sensitive e regra com mais de 16 declaracoes.

function makeNode(
  tagName: string,
  id: string,
  className: string,
  parent: SelectorNode | undefined,
  previousSibling: SelectorNode | undefined,
  childCount: number,
): SelectorNode {
  const siblingIndex = previousSibling === undefined ? 0 : (previousSibling.siblingIndex ?? 0) + 1;
  return {
    tagName,
    id,
    className,
    ancestorTagName: parent === undefined ? undefined : parent.tagName,
    ancestorId: parent === undefined ? undefined : parent.id,
    ancestorClassName: parent === undefined ? undefined : parent.className,
    attributes: undefined,
    states: undefined,
    parent,
    previousSibling,
    nextSibling: undefined,
    siblingIndex,
    childCount,
  };
}

//  #root
//   |- #p.a.b       (3 filhos)
//   |   |- span#s1.x
//   |   |- span#s2
//   |   `- b#s3.x.y
//   `- #q.Foo
const root = makeNode("div", "root", "", undefined, undefined, 2);
const p = makeNode("div", "p", "a b", root, undefined, 3);
const q = makeNode("div", "q", "Foo", root, p, 0);
const s1 = makeNode("span", "s1", "x", p, undefined, 0);
const s2 = makeNode("span", "s2", "", p, s1, 0);
const s3 = makeNode("b", "s3", "x y", p, s2, 0);

let failures = 0;

function check(selector: string, node: SelectorNode, expected: boolean): void {
  const got = matchesSelector(parseSelector(selector), node);
  if (got !== expected) {
    failures += 1;
    console.log("SELECTOR_FAIL " + selector + " on #" + node.id + " expected " + (expected ? "match" : "no match"));
  }
}

function checkSpecificity(selector: string, expected: number): void {
  const got = parseSelector(selector).specificity;
  if (got !== expected) {
    failures += 1;
    console.log("SPECIFICITY_FAIL " + selector + " expected " + expected + " got " + got);
  }
}

// compostos
check(".a.b", p, true);
check(".b.a", p, true);
check(".a.c", p, false);
check("div.a.b", p, true);
check("span.a", p, false);
check("#p.a", p, true);
check("#p.zz", p, false);
// classe case-sensitive; tipo case-insensitive
check(".Foo", q, true);
check(".foo", q, false);
check("DIV", q, true);
// combinadores
check("#root > .a", p, true);
check("#root > .x", s1, false);
check("#root .x", s1, true);
check("#root > #p > .x", s1, true);
check(".a > span.x", s1, true);
check(".a>span.x", s1, true);
check("#s1 + span", s2, true);
check("#s1+span", s2, true);
check("#s1 + b", s3, false);
check("#s1 ~ b", s3, true);
check("#s2 ~ span", s1, false);
// estruturais
check("span:first-child", s1, true);
check("span:first-child", s2, false);
check("b:last-child", s3, true);
check("span:last-child", s2, false);
check(":only-child", s1, false);
check("#root:only-child", root, true);
check("span:nth-child(2)", s2, true);
check(":nth-child(odd)", s3, true);
check(":nth-child(even)", s2, true);
check(":nth-child( 2n + 1 )", s1, true);
check(":nth-child(-n+2)", s2, true);
check(":nth-child(-n+2)", s3, false);
check(":nth-child(n+2)", s1, false);
check(":nth-last-child(1)", s3, true);
check(":nth-last-child(3)", s1, true);
// entre os parecidos: `of S` e por tipo
check("span:first-of-type", s1, true);
check("span:first-of-type", s2, false);
check("b:first-of-type", s3, true);
check("span:nth-of-type(2)", s2, true);
check("b:nth-of-type(2)", s3, false);
check(":nth-child(1 of .x)", s1, true);
check(":nth-child(even of span)", s2, true);
check(":nth-child(even of b)", s3, false);
check(":nth-child(2 of .x, b)", s3, true);
check(":nth-child(2 of)", s2, false);
checkSpecificity(":nth-child(2 of .x, #p)", 110);
// negacao
check(".x:not(.y)", s1, true);
check(".x:not(.y)", s3, false);
check(":not(.x, .y)", s2, true);
check(":not(.x, .y)", s3, false);
check("span:not(:first-child)", s2, true);
// sintaxe nao suportada nunca casa
check("div::before", p, false);
check("div:not(.a.b)", p, false);
check("div >", p, false);
check("> div", p, false);

// especificidade
checkSpecificity("#a", 100);
checkSpecificity(".a", 10);
checkSpecificity("div", 1);
checkSpecificity("div.a.b", 21);
checkSpecificity("#a .b > c", 111);
checkSpecificity(".a:first-child", 20);
checkSpecificity("div:not(.x)", 11);
checkSpecificity("ul > li + li", 3);

// regra com mais de 16 declaracoes: a cadeia `.next` percorre TODAS
let source = "#big {";
let n = 0;
while (n < 40) {
  source += " margin-top: " + n + "px;";
  n += 1;
}
source += " width: 55px; height: 10px; }";
const sheet = parse(source);
const rule = sheet.rules[0];
let chained = 0;
let lastProperty = "";
if (rule !== undefined) {
  for (const declaration of parseDeclarationBlock(rule.body)) {
    chained += 1;
    lastProperty = declaration.property;
  }
}
if (chained !== 42 || lastProperty !== "height") {
  failures += 1;
  console.log("DECLARATIONS_FAIL chained=" + chained + " last=" + lastProperty);
}

// a folha informa quais posicoes entre irmaos seus seletores consultam
const positioned = parse(".a:last-child { width: 1px; } .b:nth-child(2) { width: 2px; }");
if (positioned.positionMask !== 6) {
  failures += 1;
  console.log("POSITION_MASK_FAIL " + positioned.positionMask);
}

if (failures > 0) throw new Error("css selector engine contract: " + failures + " failures");
console.log("TS_NATIVE_UI_CSS_SELECTOR_ENGINE_CONTRACT_DONE");
