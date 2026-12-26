// See `./README.md` for maintenance contracts and parity rules.
import { describe, expect, test } from "bun:test";
import type { IRFunctionDeclaration, IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import { NATIVE_TS_MEM_INTRINSICS } from "../../features/ts/catalog.ts";
import { planF64Abi, type F64AbiOptions } from "./f64-abi.ts";

const options: F64AbiOptions = {
  enabled: true,
  locals: true,
  select: true,
  isPrivate: () => true,
  isNumberTyped: () => false,
  argRegCount: 8,
};

const id = (name: string): IRNode => ({ kind: "Identifier", name });
const num = (value: number): IRNode => ({ kind: "Literal", value });
const mul = (left: IRNode, right: IRNode): IRNode => ({ kind: "Binary", op: "mul", left, right });
const call = (name: string, ...args: IRNode[]): IRNode => ({ kind: "Call", callee: id(name), args });

function fn(name: string, params: string[], body: TopLevelStmt[]): IRFunctionDeclaration {
  return {
    kind: "function",
    name,
    params,
    paramTypes: params.map(() => "number"),
    returnType: "number",
    returnTypeSource: "checker",
    body,
  };
}

const ret = (value: IRNode): TopLevelStmt => ({ kind: "return", value });
const stmt = (ir: IRNode): TopLevelStmt => ({ kind: "expr", ir });

describe("planF64Abi", () => {
  test("funcao privada so chamada direto: parametro e retorno FP", () => {
    const half = fn("half", ["x"], [ret(mul(id("x"), num(0.5)))]);
    const plan = planF64Abi([half, stmt(call("half", num(3)))], options);
    expect(plan.functions.get("half")).toEqual({ fpParams: [0], returnsFp: true, localSlots: 0 });
  });

  test("memória flutuante recebe só o valor em FP e preserva base e deslocamento em Value", () => {
    for (const write of [NATIVE_TS_MEM_INTRINSICS.writeF32Native, NATIVE_TS_MEM_INTRINSICS.writeF64Native]) {
      const store = fn("store", ["base", "offset", "value"], [
        stmt(call(write, id("base"), id("offset"), id("value"))), ret(num(1)),
      ]);
      const plan = planF64Abi([store, stmt(call("store", num(1024), num(8), num(0.25)))], options);
      expect(plan.functions.get("store")?.fpParams).toEqual([2]);
    }
  });

  test("escrita fora do intervalo de deslocamento direto mantém o valor comum", () => {
    for (const offset of [-257, 256]) {
      const store = fn("store", ["value"], [
        stmt(call(NATIVE_TS_MEM_INTRINSICS.writeF64Native, num(1024), num(offset), id("value"))), ret(num(1)),
      ]);
      const plan = planF64Abi([store, stmt(call("store", num(0.25)))], options);
      expect(plan.functions.get("store")?.fpParams ?? []).toEqual([]);
    }
  });

  test("desligado: plano vazio", () => {
    const half = fn("half", ["x"], [ret(mul(id("x"), num(0.5)))]);
    expect(planF64Abi([half, stmt(call("half", num(3)))], { ...options, enabled: false }).functions.size).toBe(0);
  });

  test("funcao usada como valor fica em Value", () => {
    const half = fn("half", ["x"], [ret(mul(id("x"), num(0.5)))]);
    const plan = planF64Abi([half, stmt(call("half", num(3))), stmt({ kind: "Assignment", op: "assign", target: id("keep"), value: id("half") })], options);
    expect(plan.functions.has("half")).toBe(false);
  });

  test("chamada com menos argumentos que parametros: Value", () => {
    const half = fn("half", ["x"], [ret(mul(id("x"), num(0.5)))]);
    expect(planF64Abi([half, stmt(call("half"))], options).functions.has("half")).toBe(false);
  });

  test("funcao nao privada (exportada): Value", () => {
    const half = fn("half", ["x"], [ret(mul(id("x"), num(0.5)))]);
    expect(planF64Abi([half, stmt(call("half", num(1)))], { ...options, isPrivate: () => false }).functions.has("half")).toBe(false);
  });

  test("parametro lido em contexto Value deixa de ser FP (cada leitura reboxaria)", () => {
    const show = fn("show", ["x"], [ret(call("String", id("x")))]);
    expect(planF64Abi([show, stmt(call("show", num(0.5)))], options).functions.has("show")).toBe(false);
  });

  test("retorno que repassa um Value existente nao e FP", () => {
    const same: IRFunctionDeclaration = { ...fn("same", ["x"], [ret(id("x"))]), paramTypes: ["unknown"] };
    const plan = planF64Abi([same, stmt(call("same", num(0.5)))], options);
    expect(plan.functions.get("same")?.returnsFp ?? false).toBe(false);
  });

  test("return dentro de try: Value", () => {
    const body: TopLevelStmt[] = [{ kind: "try", tryBody: [ret(mul(id("x"), num(0.5)))], finallyBlock: [] }];
    const guarded = fn("guarded", ["x"], body);
    expect(planF64Abi([guarded, stmt(call("guarded", num(1)))], options).functions.get("guarded")?.returnsFp ?? false).toBe(false);
  });

  test("local fracionario so lido na lane vira slot cru e o corpo e reescrito", () => {
    const body: TopLevelStmt[] = [
      { kind: "decl", name: "h", initializer: mul(id("x"), num(0.5)) },
      ret(mul(id("h"), id("h"))),
    ];
    const chain = fn("chain", ["x"], body);
    const plan = planF64Abi([chain, stmt(call("chain", num(4)))], options);
    expect(plan.functions.get("chain")?.localSlots).toBe(1);
    const rewritten = plan.bodies.get("chain");
    expect(rewritten?.[0]).toMatchObject({ kind: "expr", ir: { kind: "Call", callee: { name: "__ntsc_f64_set" } } });
  });

  test("local lido em Value continua Value", () => {
    const body: TopLevelStmt[] = [
      { kind: "decl", name: "h", initializer: mul(id("x"), num(0.5)) },
      ret(call("String", id("h"))),
    ];
    const plan = planF64Abi([fn("viaString", ["x"], body), stmt(call("viaString", num(4)))], options);
    expect(plan.functions.get("viaString")?.localSlots ?? 0).toBe(0);
  });

  test("locais com o mesmo nome em blocos irmaos sao independentes", () => {
    const branch = (cond: IRNode, factor: number): TopLevelStmt => ({
      kind: "if",
      condition: cond,
      then: [
        { kind: "decl", name: "t", initializer: mul(id("x"), num(factor)) },
        stmt({ kind: "Assignment", op: "assign", target: id("out"), value: id("t") }),
      ],
    });
    const body: TopLevelStmt[] = [
      { kind: "decl", name: "out", initializer: num(0) },
      branch({ kind: "Literal", value: 1 }, 0.5),
      branch({ kind: "Literal", value: 0 }, 0.25),
      ret(id("out")),
    ];
    const plan = planF64Abi([fn("siblings", ["x"], body), stmt(call("siblings", num(2)))], options);
    expect(plan.functions.get("siblings")?.localSlots).toBe(3);
  });

  test("comparacao de native:number e operacao da lane: parametro e retorno FP", () => {
    const clamp = fn("clampNN", ["x"], [
      ret({ kind: "Conditional", condition: call("__ntsc_number_ge_native", id("x"), num(0)), consequent: call("__ntsc_number_add_native", id("x"), num(0)), alternate: num(0) }),
    ]);
    const plan = planF64Abi([clamp, stmt(call("clampNN", num(3)))], options);
    expect(plan.functions.get("clampNN")).toEqual({ fpParams: [0], returnsFp: true, localSlots: 0 });
    expect(plan.wrappers.get("__ntsc_number_ge_native")).toBe("ge");
    expect(plan.wrappers.get("__ntsc_value_strict_eq_native")).toBe("eq");
  });

  test("wrapper de comparacao e reconhecido pelo corpo; NTSC_F64_CMP=0 o tira", () => {
    const wrapper = fn("number_lt", ["a", "b"], [ret(call("__ntsc_number_lt_native", id("a"), id("b")))]);
    expect(planF64Abi([wrapper], options).wrappers.get("number_lt")).toBe("lt");
    const saved = process.env.NTSC_F64_CMP;
    process.env.NTSC_F64_CMP = "0";
    try {
      const off = planF64Abi([wrapper], options);
      expect(off.wrappers.has("number_lt")).toBe(false);
      expect(off.wrappers.has("__ntsc_number_ge_native")).toBe(false);
    } finally {
      if (saved === undefined) delete process.env.NTSC_F64_CMP;
      else process.env.NTSC_F64_CMP = saved;
    }
  });

  test("comparacao com operando nao provado numerico continua leitura Value", () => {
    const mixed: IRFunctionDeclaration = { ...fn("mixed", ["x", "y"], [ret(call("__ntsc_number_lt_native", id("x"), id("y")))]), paramTypes: ["number", "unknown"], returnType: "boolean" };
    expect(planF64Abi([mixed, stmt(call("mixed", num(1), num(2)))], options).functions.has("mixed")).toBe(false);
  });

  test("`x * k | 0` e sumidouro da lane: parametro e retorno FP; `x | 0` com folha nao", () => {
    const or0 = (operand: IRNode): IRNode => ({ kind: "Binary", op: "bor", left: operand, right: num(0) });
    const planned = planF64Abi([fn("trunc", ["x"], [ret(or0(mul(id("x"), num(0.5))))]), stmt(call("trunc", num(9)))], options);
    expect(planned.functions.get("trunc")).toEqual({ fpParams: [0], returnsFp: true, localSlots: 0 });
    const leaf = planF64Abi([fn("leafOr", ["x"], [ret(or0(id("x")))]), stmt(call("leafOr", num(9)))], options);
    expect(leaf.functions.has("leafOr")).toBe(false);
    const saved = process.env.NTSC_F64_INT32;
    process.env.NTSC_F64_INT32 = "0";
    try {
      expect(planF64Abi([fn("trunc", ["x"], [ret(or0(mul(id("x"), num(0.5))))]), stmt(call("trunc", num(9)))], options).functions.get("trunc")?.returnsFp ?? false).toBe(false);
    } finally {
      if (saved === undefined) delete process.env.NTSC_F64_INT32;
      else process.env.NTSC_F64_INT32 = saved;
    }
  });

  test("local do checker (numberTyped) e operando numerico: o local derivado vira cru", () => {
    const body = (typed: boolean): TopLevelStmt[] => [
      typed ? { kind: "decl", name: "k", initializer: call("lookup"), numberTyped: true } : { kind: "decl", name: "k", initializer: call("lookup") },
      { kind: "decl", name: "h", initializer: { kind: "Binary", op: "add", left: id("x"), right: id("k") } },
      ret(mul(id("h"), num(0.5))),
    ];
    const withProof = planF64Abi([fn("sum", ["x"], body(true)), stmt(call("sum", num(1)))], options);
    const without = planF64Abi([fn("sum", ["x"], body(false)), stmt(call("sum", num(1)))], options);
    expect(withProof.functions.get("sum")?.localSlots).toBe(1);
    expect(without.functions.get("sum")?.localSlots ?? 0).toBe(0);
  });

  test("local cru sem evidencia de fracao (inteiro) entra; NTSC_F64_LOCAL_EVIDENCE=1 volta a exigi-la", () => {
    const body: TopLevelStmt[] = [
      { kind: "decl", name: "n", initializer: num(0) },
      stmt({ kind: "Assignment", op: "addAssign", target: id("n"), value: num(1) }),
      ret(mul(id("n"), num(2))),
    ];
    const run = (): number | undefined => planF64Abi([fn("count", ["x"], body), stmt(call("count", num(1)))], options).functions.get("count")?.localSlots;
    expect(run()).toBe(1);
    const saved = process.env.NTSC_F64_LOCAL_EVIDENCE;
    process.env.NTSC_F64_LOCAL_EVIDENCE = "1";
    try {
      expect(run() ?? 0).toBe(0);
    } finally {
      if (saved === undefined) delete process.env.NTSC_F64_LOCAL_EVIDENCE;
      else process.env.NTSC_F64_LOCAL_EVIDENCE = saved;
    }
  });

  test("orcamento de slots: passando do teto fica o local mais definido em laco, em vez de perder todos", () => {
    const decls: TopLevelStmt[] = [];
    const names: string[] = [];
    for (let i = 0; i < 30; i++) {
      names.push(`cold${i}`);
      decls.push({ kind: "decl", name: `cold${i}`, initializer: mul(id("x"), num(0.5)) });
    }
    decls.push({ kind: "decl", name: "hot", initializer: num(0) });
    decls.push({
      kind: "while",
      condition: { kind: "Literal", value: 1 },
      body: [stmt({ kind: "Assignment", op: "addAssign", target: id("hot"), value: mul(id("x"), num(1.5)) })],
    });
    for (const name of ["hot", ...names]) decls.push(stmt(call("sink", mul(id(name), num(2)))));
    decls.push(ret(num(0)));
    const plan = planF64Abi([fn("many", ["x"], decls), stmt(call("many", num(1)))], options);
    // 28 slots - 1 parametro - 2 reservados
    expect(plan.functions.get("many")?.localSlots).toBe(25);
    const rewritten = JSON.stringify(plan.bodies.get("many"));
    expect(rewritten.includes('"name":"hot"')).toBe(false);
    const saved = process.env.NTSC_F64_RANKED_SLOTS;
    process.env.NTSC_F64_RANKED_SLOTS = "0";
    try {
      expect(planF64Abi([fn("many", ["x"], decls), stmt(call("many", num(1)))], options).functions.get("many")?.localSlots ?? 0).toBe(0);
    } finally {
      if (saved === undefined) delete process.env.NTSC_F64_RANKED_SLOTS;
      else process.env.NTSC_F64_RANKED_SLOTS = saved;
    }
  });
});
