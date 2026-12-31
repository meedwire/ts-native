// Names of the browser, of Node and of a newer JavaScript: what TypeScript only calls unknown is answered with what to use here (KNOWN_ISSUES §678).
import { console } from "native:console";
import { Date } from "native:date";
const now = Temporal.Now.instant();
const day = new Date().toJSON("a");
const text = atob("b2k=");
const other = btoa("oi");
const id = crypto.randomUUID();
const wasm = new WebAssembly.Module(new Uint8Array(1));
localStorage.setItem("a", "b");
const fs = require("fs");
const here = import.meta.url;
const typo = consolee;
