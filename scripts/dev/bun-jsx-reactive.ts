/**
 * Espelho, no Bun, da baixa de JSX do compilador (`packages/ts-native-compiler/src/parser/lower.ts`, `lowerJsxChild`/`lowerJsxPropsAndKey`):
 * dentro de um elemento NAO-componente (tag minuscula, `Fragment`, ou qualquer tag que nao seja Identificador maiusculo) e de
 * fragmentos, uma expressao `{... x.get() ...}` (fora de funcoes aninhadas) vira `reactive(() => expr)`, e o mesmo vale para o
 * atributo `value` de elemento intrinseco. Salvo opt-in em nativeCompiler.jsxReactiveChildren, filhos de componente (`<Foo>{x.get()}</Foo>`) e os demais atributos NAO sao embrulhados.
 * Sem esta baixa o motor no Bun le o signal uma vez e nenhum texto reativo e rastreado (o patch reativo "nao ve" a mudanca).
 *
 * A decisao "esta expressao tem `.get()`" e a mesma do compilador (`jsxExpressionContainsReactiveGetCall`, importada de
 * `packages/ts-native-compiler/src/pipeline/tsx.ts`): nao ha uma segunda definicao para divergir. Edicao por troca de texto (posicoes), sem reprint.
 */
// Mesma copia do TypeScript que o compilador usa (packages/ts-native-compiler tem a sua, ^5): os tipos do AST tem que ser os dele.
import ts from "../../packages/ts-native-compiler/node_modules/typescript";
import { forwardsReactiveChildren, jsxExpressionContainsReactiveGetCall } from "../../packages/ts-native-compiler/src/pipeline/tsx.ts";

const REACTIVE_IMPORT = `import { reactive as __ntui_bun_reactive } from "@meedwire/ts-native-ui/jsx-runtime";\n`;

function isComponentTag(tag: ts.JsxTagNameExpression): boolean {
  return ts.isIdentifier(tag) && /^[A-Z]/.test(tag.text) && tag.text !== "Fragment";
}

type Edit = { start: number; end: number };

function collectEdits(sourceFile: ts.SourceFile): Edit[] {
  const edits: Edit[] = [];
  const wrapChildren = (children: readonly ts.JsxChild[]): void => {
    for (const child of children) {
      if (ts.isJsxExpression(child) && child.expression !== undefined && jsxExpressionContainsReactiveGetCall(child.expression)) {
        edits.push({ start: child.expression.getStart(sourceFile), end: child.expression.getEnd() });
      }
    }
  };
  const wrapValueAttribute = (attrs: ts.JsxAttributes): void => {
    for (const attr of attrs.properties) {
      if (ts.isJsxSpreadAttribute(attr) || attr.name.getText(sourceFile) !== "value") continue;
      const init = attr.initializer;
      if (init !== undefined && ts.isJsxExpression(init) && init.expression !== undefined && jsxExpressionContainsReactiveGetCall(init.expression)) {
        edits.push({ start: init.expression.getStart(sourceFile), end: init.expression.getEnd() });
      }
    }
  };
  const visit = (node: ts.Node): void => {
    if (ts.isJsxElement(node)) {
      const tag = node.openingElement.tagName;
      if (!isComponentTag(tag) || forwardsReactiveChildren(sourceFile, tag)) wrapChildren(node.children);
      if (!isComponentTag(tag)) wrapValueAttribute(node.openingElement.attributes);
    } else if (ts.isJsxSelfClosingElement(node)) {
      if (!isComponentTag(node.tagName)) wrapValueAttribute(node.attributes);
    } else if (ts.isJsxFragment(node)) {
      wrapChildren(node.children);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return edits;
}

// Devolve o fonte transformado, ou `undefined` quando nada a embrulhar (o Bun segue com o carregamento normal).
export function bunLowerReactiveJsx(path: string, text: string): string | undefined {
  if (!text.includes(".get(")) return undefined;
  const sourceFile = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const edits = collectEdits(sourceFile);
  if (edits.length === 0) return undefined;
  // Do fim para o inicio, para as posicoes anteriores continuarem validas.
  edits.sort((a, b) => b.start - a.start);
  let out = text;
  for (const e of edits) {
    const added = "__ntui_bun_reactive(() => (".length + "))".length;
    out = `${out.slice(0, e.start)}__ntui_bun_reactive(() => (${out.slice(e.start, e.end)}))${out.slice(e.end)}`;
    // ui-reference (achado de ferramenta): uma expressao reativa DENTRO de outra (`{a.get() ? <b>{c.get()}</b> : null}`) encolhia o fim da externa.
    for (const outer of edits) if (outer !== e && outer.start < e.start && outer.end >= e.end) outer.end += added;
  }
  return REACTIVE_IMPORT + out;
}
