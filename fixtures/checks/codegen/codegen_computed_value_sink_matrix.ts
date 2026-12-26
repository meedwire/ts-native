import "native:string";
import { console } from "native:console";

// Fixture metamorfica (KNOWN_ISSUES §316): o MESMO valor calculado (aritmetica inteira, fracionaria, mista e com chamada,
// nunca constante) cruza {campo, local, elemento de array, argumento, retorno} x {new C(x), f(x), {k: x}, [x]}.
// Cada celula tem que imprimir o que o Node imprime; a regressao "campo = new C(m * 4)" so aparecia nesta combinacao.
class Foo { n: number; constructor(n: number) { this.n = n; } }
type Lit = { k: number };
type BoxFoo = { v: Foo };
type BoxNumber = { v: number };
type BoxLit = { v: Lit };
type BoxArr = { v: number[] };
let m = 8;
function g(x: number): number { return x + 1; }
function idn(x: number): number { return x; }
function takeFoo(v: Foo): Foo { return v; }
function takeNumber(v: number): number { return v; }
function takeLit(v: Lit): Lit { return v; }
function takeArr(v: number[]): number[] { return v; }
function new_field_int(): string { const b: BoxFoo = { v: new Foo(1) }; b.v = new Foo(m * 4); return "" + b.v.n; }
function new_field_frac(): string { const b: BoxFoo = { v: new Foo(1) }; b.v = new Foo(m / 4 + 0.5); return "" + b.v.n; }
function new_field_mixed(): string { const b: BoxFoo = { v: new Foo(1) }; b.v = new Foo(m * 4 + m / 4); return "" + b.v.n; }
function new_field_withcall(): string { const b: BoxFoo = { v: new Foo(1) }; b.v = new Foo(g(m) * 4 + 1); return "" + b.v.n; }
function new_local_int(): string { let x: Foo = new Foo(1); x = new Foo(m * 4); return "" + x.n; }
function new_local_frac(): string { let x: Foo = new Foo(1); x = new Foo(m / 4 + 0.5); return "" + x.n; }
function new_local_mixed(): string { let x: Foo = new Foo(1); x = new Foo(m * 4 + m / 4); return "" + x.n; }
function new_local_withcall(): string { let x: Foo = new Foo(1); x = new Foo(g(m) * 4 + 1); return "" + x.n; }
function new_elem_int(): string { const a: Foo[] = [new Foo(1)]; a[0] = new Foo(m * 4); return "" + a[0].n; }
function new_elem_frac(): string { const a: Foo[] = [new Foo(1)]; a[0] = new Foo(m / 4 + 0.5); return "" + a[0].n; }
function new_elem_mixed(): string { const a: Foo[] = [new Foo(1)]; a[0] = new Foo(m * 4 + m / 4); return "" + a[0].n; }
function new_elem_withcall(): string { const a: Foo[] = [new Foo(1)]; a[0] = new Foo(g(m) * 4 + 1); return "" + a[0].n; }
function new_arg_int(): string { const r = takeFoo(new Foo(m * 4)); return "" + r.n; }
function new_arg_frac(): string { const r = takeFoo(new Foo(m / 4 + 0.5)); return "" + r.n; }
function new_arg_mixed(): string { const r = takeFoo(new Foo(m * 4 + m / 4)); return "" + r.n; }
function new_arg_withcall(): string { const r = takeFoo(new Foo(g(m) * 4 + 1)); return "" + r.n; }
function new_ret_intMake(): Foo { return new Foo(m * 4); }
function new_ret_int(): string { return "" + new_ret_intMake().n; }
function new_ret_fracMake(): Foo { return new Foo(m / 4 + 0.5); }
function new_ret_frac(): string { return "" + new_ret_fracMake().n; }
function new_ret_mixedMake(): Foo { return new Foo(m * 4 + m / 4); }
function new_ret_mixed(): string { return "" + new_ret_mixedMake().n; }
function new_ret_withcallMake(): Foo { return new Foo(g(m) * 4 + 1); }
function new_ret_withcall(): string { return "" + new_ret_withcallMake().n; }
function call_field_int(): string { const b: BoxNumber = { v: 1 }; b.v = idn(m * 4); return "" + b.v; }
function call_field_frac(): string { const b: BoxNumber = { v: 1 }; b.v = idn(m / 4 + 0.5); return "" + b.v; }
function call_field_mixed(): string { const b: BoxNumber = { v: 1 }; b.v = idn(m * 4 + m / 4); return "" + b.v; }
function call_field_withcall(): string { const b: BoxNumber = { v: 1 }; b.v = idn(g(m) * 4 + 1); return "" + b.v; }
function call_local_int(): string { let x: number = 1; x = idn(m * 4); return "" + x; }
function call_local_frac(): string { let x: number = 1; x = idn(m / 4 + 0.5); return "" + x; }
function call_local_mixed(): string { let x: number = 1; x = idn(m * 4 + m / 4); return "" + x; }
function call_local_withcall(): string { let x: number = 1; x = idn(g(m) * 4 + 1); return "" + x; }
function call_elem_int(): string { const a: number[] = [1]; a[0] = idn(m * 4); return "" + a[0]; }
function call_elem_frac(): string { const a: number[] = [1]; a[0] = idn(m / 4 + 0.5); return "" + a[0]; }
function call_elem_mixed(): string { const a: number[] = [1]; a[0] = idn(m * 4 + m / 4); return "" + a[0]; }
function call_elem_withcall(): string { const a: number[] = [1]; a[0] = idn(g(m) * 4 + 1); return "" + a[0]; }
function call_arg_int(): string { const r = takeNumber(idn(m * 4)); return "" + r; }
function call_arg_frac(): string { const r = takeNumber(idn(m / 4 + 0.5)); return "" + r; }
function call_arg_mixed(): string { const r = takeNumber(idn(m * 4 + m / 4)); return "" + r; }
function call_arg_withcall(): string { const r = takeNumber(idn(g(m) * 4 + 1)); return "" + r; }
function call_ret_intMake(): number { return idn(m * 4); }
function call_ret_int(): string { return "" + call_ret_intMake(); }
function call_ret_fracMake(): number { return idn(m / 4 + 0.5); }
function call_ret_frac(): string { return "" + call_ret_fracMake(); }
function call_ret_mixedMake(): number { return idn(m * 4 + m / 4); }
function call_ret_mixed(): string { return "" + call_ret_mixedMake(); }
function call_ret_withcallMake(): number { return idn(g(m) * 4 + 1); }
function call_ret_withcall(): string { return "" + call_ret_withcallMake(); }
function lit_field_int(): string { const b: BoxLit = { v: { k: 1 } }; b.v = { k: m * 4 }; return "" + b.v.k; }
function lit_field_frac(): string { const b: BoxLit = { v: { k: 1 } }; b.v = { k: m / 4 + 0.5 }; return "" + b.v.k; }
function lit_field_mixed(): string { const b: BoxLit = { v: { k: 1 } }; b.v = { k: m * 4 + m / 4 }; return "" + b.v.k; }
function lit_field_withcall(): string { const b: BoxLit = { v: { k: 1 } }; b.v = { k: g(m) * 4 + 1 }; return "" + b.v.k; }
function lit_local_int(): string { let x: Lit = { k: 1 }; x = { k: m * 4 }; return "" + x.k; }
function lit_local_frac(): string { let x: Lit = { k: 1 }; x = { k: m / 4 + 0.5 }; return "" + x.k; }
function lit_local_mixed(): string { let x: Lit = { k: 1 }; x = { k: m * 4 + m / 4 }; return "" + x.k; }
function lit_local_withcall(): string { let x: Lit = { k: 1 }; x = { k: g(m) * 4 + 1 }; return "" + x.k; }
function lit_elem_int(): string { const a: Lit[] = [{ k: 1 }]; a[0] = { k: m * 4 }; return "" + a[0].k; }
function lit_elem_frac(): string { const a: Lit[] = [{ k: 1 }]; a[0] = { k: m / 4 + 0.5 }; return "" + a[0].k; }
function lit_elem_mixed(): string { const a: Lit[] = [{ k: 1 }]; a[0] = { k: m * 4 + m / 4 }; return "" + a[0].k; }
function lit_elem_withcall(): string { const a: Lit[] = [{ k: 1 }]; a[0] = { k: g(m) * 4 + 1 }; return "" + a[0].k; }
function lit_arg_int(): string { const r = takeLit({ k: m * 4 }); return "" + r.k; }
function lit_arg_frac(): string { const r = takeLit({ k: m / 4 + 0.5 }); return "" + r.k; }
function lit_arg_mixed(): string { const r = takeLit({ k: m * 4 + m / 4 }); return "" + r.k; }
function lit_arg_withcall(): string { const r = takeLit({ k: g(m) * 4 + 1 }); return "" + r.k; }
function lit_ret_intMake(): Lit { return { k: m * 4 }; }
function lit_ret_int(): string { return "" + lit_ret_intMake().k; }
function lit_ret_fracMake(): Lit { return { k: m / 4 + 0.5 }; }
function lit_ret_frac(): string { return "" + lit_ret_fracMake().k; }
function lit_ret_mixedMake(): Lit { return { k: m * 4 + m / 4 }; }
function lit_ret_mixed(): string { return "" + lit_ret_mixedMake().k; }
function lit_ret_withcallMake(): Lit { return { k: g(m) * 4 + 1 }; }
function lit_ret_withcall(): string { return "" + lit_ret_withcallMake().k; }
function arr_field_int(): string { const b: BoxArr = { v: [1] }; b.v = [m * 4]; return "" + b.v[0]; }
function arr_field_frac(): string { const b: BoxArr = { v: [1] }; b.v = [m / 4 + 0.5]; return "" + b.v[0]; }
function arr_field_mixed(): string { const b: BoxArr = { v: [1] }; b.v = [m * 4 + m / 4]; return "" + b.v[0]; }
function arr_field_withcall(): string { const b: BoxArr = { v: [1] }; b.v = [g(m) * 4 + 1]; return "" + b.v[0]; }
function arr_local_int(): string { let x: number[] = [1]; x = [m * 4]; return "" + x[0]; }
function arr_local_frac(): string { let x: number[] = [1]; x = [m / 4 + 0.5]; return "" + x[0]; }
function arr_local_mixed(): string { let x: number[] = [1]; x = [m * 4 + m / 4]; return "" + x[0]; }
function arr_local_withcall(): string { let x: number[] = [1]; x = [g(m) * 4 + 1]; return "" + x[0]; }
function arr_elem_int(): string { const a: number[][] = [[1]]; a[0] = [m * 4]; return "" + a[0][0]; }
function arr_elem_frac(): string { const a: number[][] = [[1]]; a[0] = [m / 4 + 0.5]; return "" + a[0][0]; }
function arr_elem_mixed(): string { const a: number[][] = [[1]]; a[0] = [m * 4 + m / 4]; return "" + a[0][0]; }
function arr_elem_withcall(): string { const a: number[][] = [[1]]; a[0] = [g(m) * 4 + 1]; return "" + a[0][0]; }
function arr_arg_int(): string { const r = takeArr([m * 4]); return "" + r[0]; }
function arr_arg_frac(): string { const r = takeArr([m / 4 + 0.5]); return "" + r[0]; }
function arr_arg_mixed(): string { const r = takeArr([m * 4 + m / 4]); return "" + r[0]; }
function arr_arg_withcall(): string { const r = takeArr([g(m) * 4 + 1]); return "" + r[0]; }
function arr_ret_intMake(): number[] { return [m * 4]; }
function arr_ret_int(): string { return "" + arr_ret_intMake()[0]; }
function arr_ret_fracMake(): number[] { return [m / 4 + 0.5]; }
function arr_ret_frac(): string { return "" + arr_ret_fracMake()[0]; }
function arr_ret_mixedMake(): number[] { return [m * 4 + m / 4]; }
function arr_ret_mixed(): string { return "" + arr_ret_mixedMake()[0]; }
function arr_ret_withcallMake(): number[] { return [g(m) * 4 + 1]; }
function arr_ret_withcall(): string { return "" + arr_ret_withcallMake()[0]; }

console.log("new_field_int " + new_field_int());
console.log("new_field_frac " + new_field_frac());
console.log("new_field_mixed " + new_field_mixed());
console.log("new_field_withcall " + new_field_withcall());
console.log("new_local_int " + new_local_int());
console.log("new_local_frac " + new_local_frac());
console.log("new_local_mixed " + new_local_mixed());
console.log("new_local_withcall " + new_local_withcall());
console.log("new_elem_int " + new_elem_int());
console.log("new_elem_frac " + new_elem_frac());
console.log("new_elem_mixed " + new_elem_mixed());
console.log("new_elem_withcall " + new_elem_withcall());
console.log("new_arg_int " + new_arg_int());
console.log("new_arg_frac " + new_arg_frac());
console.log("new_arg_mixed " + new_arg_mixed());
console.log("new_arg_withcall " + new_arg_withcall());
console.log("new_ret_int " + new_ret_int());
console.log("new_ret_frac " + new_ret_frac());
console.log("new_ret_mixed " + new_ret_mixed());
console.log("new_ret_withcall " + new_ret_withcall());
console.log("call_field_int " + call_field_int());
console.log("call_field_frac " + call_field_frac());
console.log("call_field_mixed " + call_field_mixed());
console.log("call_field_withcall " + call_field_withcall());
console.log("call_local_int " + call_local_int());
console.log("call_local_frac " + call_local_frac());
console.log("call_local_mixed " + call_local_mixed());
console.log("call_local_withcall " + call_local_withcall());
console.log("call_elem_int " + call_elem_int());
console.log("call_elem_frac " + call_elem_frac());
console.log("call_elem_mixed " + call_elem_mixed());
console.log("call_elem_withcall " + call_elem_withcall());
console.log("call_arg_int " + call_arg_int());
console.log("call_arg_frac " + call_arg_frac());
console.log("call_arg_mixed " + call_arg_mixed());
console.log("call_arg_withcall " + call_arg_withcall());
console.log("call_ret_int " + call_ret_int());
console.log("call_ret_frac " + call_ret_frac());
console.log("call_ret_mixed " + call_ret_mixed());
console.log("call_ret_withcall " + call_ret_withcall());
console.log("lit_field_int " + lit_field_int());
console.log("lit_field_frac " + lit_field_frac());
console.log("lit_field_mixed " + lit_field_mixed());
console.log("lit_field_withcall " + lit_field_withcall());
console.log("lit_local_int " + lit_local_int());
console.log("lit_local_frac " + lit_local_frac());
console.log("lit_local_mixed " + lit_local_mixed());
console.log("lit_local_withcall " + lit_local_withcall());
console.log("lit_elem_int " + lit_elem_int());
console.log("lit_elem_frac " + lit_elem_frac());
console.log("lit_elem_mixed " + lit_elem_mixed());
console.log("lit_elem_withcall " + lit_elem_withcall());
console.log("lit_arg_int " + lit_arg_int());
console.log("lit_arg_frac " + lit_arg_frac());
console.log("lit_arg_mixed " + lit_arg_mixed());
console.log("lit_arg_withcall " + lit_arg_withcall());
console.log("lit_ret_int " + lit_ret_int());
console.log("lit_ret_frac " + lit_ret_frac());
console.log("lit_ret_mixed " + lit_ret_mixed());
console.log("lit_ret_withcall " + lit_ret_withcall());
console.log("arr_field_int " + arr_field_int());
console.log("arr_field_frac " + arr_field_frac());
console.log("arr_field_mixed " + arr_field_mixed());
console.log("arr_field_withcall " + arr_field_withcall());
console.log("arr_local_int " + arr_local_int());
console.log("arr_local_frac " + arr_local_frac());
console.log("arr_local_mixed " + arr_local_mixed());
console.log("arr_local_withcall " + arr_local_withcall());
console.log("arr_elem_int " + arr_elem_int());
console.log("arr_elem_frac " + arr_elem_frac());
console.log("arr_elem_mixed " + arr_elem_mixed());
console.log("arr_elem_withcall " + arr_elem_withcall());
console.log("arr_arg_int " + arr_arg_int());
console.log("arr_arg_frac " + arr_arg_frac());
console.log("arr_arg_mixed " + arr_arg_mixed());
console.log("arr_arg_withcall " + arr_arg_withcall());
console.log("arr_ret_int " + arr_ret_int());
console.log("arr_ret_frac " + arr_ret_frac());
console.log("arr_ret_mixed " + arr_ret_mixed());
console.log("arr_ret_withcall " + arr_ret_withcall());
console.log("DONE");
