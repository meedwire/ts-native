// O método lido por uma chave em variável, por um padrão sem declaração e perguntado com `in`.
import { console } from "native:console";
import { Date } from "native:date";
type Q = { getTime(): number; getDate(): number };
const d = new Date(1000);
const a = (x: Q): string => { let getTime: unknown; ({ getTime } = x); return typeof getTime; };
const b = (x: Q): string => { const k = "getTime"; return typeof x[k] + String(x[k]()); };
const c = (x: Q, k: "getTime" | "getDate"): string => typeof x[k];
const e = (x: Q, k: "getTime" | "getDate"): string => { try { return String(x[k]()); } catch { return "lanca"; } };
const f = (x: Q, k: "getTime" | "getDate"): string => String(k in x);
console.log(a(d), b(d), c(d, "getTime"), f(d, "getTime"));
const h = (x: Q): string => { let t: () => number = () => 1; ({ getTime: t } = x); try { return String(t()); } catch { return "lanca"; } };
const i = (x: Q, k: "getTime" | "getDate"): string => { const { [k]: t } = x; return typeof t; };
const o = { getTime: () => 4, getDate: () => 5 };
console.log(h(d), i(d, "getDate"), a(o), b(o), c(o, "getDate"), e(o, "getDate"), f(o, "getDate"), h(o), i(o, "getTime"));
