import { expect, test } from "bun:test";
import { inlineStyleCss, type InlineStyle } from "./inline-style.ts";

test("serializa medidas RN, cores e números sem unidade", () => {
  const style: InlineStyle = {
    width: "50%", marginTop: -2, paddingHorizontal: 4, borderRadius: 2.5,
    backgroundColor: "#123456", color: "rgba(0, 0, 0, 0.5)",
    flex: 1, flexGrow: 2, flexShrink: 0, opacity: 0.5, zIndex: 3, fontWeight: 700,
  };
  expect(inlineStyleCss(style, ".card")).toBe(
    ".card{width:50%;margin-top:-2px;padding-left:4px;padding-right:4px;border-radius:2.5px;" +
    "background-color:#123456;color:rgba(0, 0, 0, 0.5);flex:1;flex-grow:2;flex-shrink:0;opacity:0.5;z-index:3;font-weight:700;}",
  );
});

test("emite a base antes das variantes e preserva a ordem das regras aninhadas", () => {
  const style: InlineStyle = {
    ":hover": { color: "blue" },
    "@media (min-width: 700px)": { width: 320, ":active": { opacity: 0 } },
    color: "red",
  };
  expect(inlineStyleCss(style, "#item")).toBe(
    "#item{color:red;}#item:hover{color:blue;}@media (min-width: 700px){#item{width:320px;}#item:active{opacity:0;}}",
  );
});

test("descarta entradas inseguras sem perder declarações vizinhas", () => {
  const unsafe = {
    "color:red;display": "none", color: "red;display:none", width: Infinity,
    height: NaN, background: "url(evil)", fontFamily: "a/*", border: "rgb(0",
    ":hover,body": { width: 1 }, "@media (min-width: 1px){body": { width: 1 },
    ":active": { color: "red}body{display:none" }, padding: 8,
  };
  expect(inlineStyleCss(unsafe, ".box")).toBe(".box{padding:8px;}");
  expect(inlineStyleCss({ color: "red" }, ".box,body")).toBe("");
  expect(inlineStyleCss({}, ".box")).toBe("");
});

test("aceita funções com parênteses fechados e recusa endereço, comentário e parêntese aberto", () => {
  expect(inlineStyleCss({ transform: "translateX(-78%) rotate(4deg)", transition: "transform 320ms cubic-bezier(0.2, 0, 0, 1)", width: "calc(50% - 2 * (4px + 1px))" }, ".a")).toBe(
    ".a{transform:translateX(-78%) rotate(4deg);transition:transform 320ms cubic-bezier(0.2, 0, 0, 1);width:calc(50% - 2 * (4px + 1px));}");
  expect(inlineStyleCss({ transform: "scale(1))", width: "calc((1px)", background: "URL(x)", height: "calc(1px/*)" }, ".a")).toBe("");
});

test("o número de lineHeight é quantas vezes a fonte, como no React; outra medida vai em texto", () => {
  expect(inlineStyleCss({ lineHeight: 1.5, letterSpacing: 2 }, ".a")).toBe(".a{line-height:1.5;letter-spacing:2px;}");
  expect(inlineStyleCss({ lineHeight: "24px" }, ".a")).toBe(".a{line-height:24px;}");
});
