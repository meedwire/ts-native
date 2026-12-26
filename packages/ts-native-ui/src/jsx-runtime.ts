import type { UINode } from "./nodes.ts";
import type { UIIntrinsicElements, UIJsxKey } from "./jsx-types.ts";

export { Fragment, jsx, jsxComponent, jsxs } from "./jsx.ts";
export { reactive } from "./signals.ts";
export type {
  UIBaseAttributes,
  UIChild,
  UIChildren,
  UIImageAttributes,
  UIInputAttributes,
  UIIntrinsicElements,
  UIJsxKey,
  UIScalarProp,
} from "./jsx-types.ts";

// Os tipos de JSX vem do PROPRIO pacote: o compilador nao le o tsconfig do app, entao um
// `ui-env.d.ts` por exemplo nunca entrava no programa. Quem importa `ts-native-ui/jsx-runtime`
// (o que todo `.tsx` faz) recebe o namespace `JSX` global junto.
declare global {
  namespace JSX {
    type Element = UINode;
    interface IntrinsicElements extends UIIntrinsicElements {}
    interface IntrinsicAttributes {
      key?: UIJsxKey;
    }
    interface ElementChildrenAttribute {
      children: {};
    }
  }
}
