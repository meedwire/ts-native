import { abi, foreign, type i32 } from "native:ffi";
import { mem } from "native:mem";

// Custo da chave acrescentada (expando) no build shared (KNOWN_ISSUES §316): 1000 objetos x 50 chaves iguais, na mesma
// ordem. Depois do aquecimento (as chaves ja internadas) cada `o[k] = v` nao pode alocar no heap do ts-native: so o `{}`
// de cada objeto (o contador e o do KNOWN_ISSUES §306, `_ntsc_memory_snapshot_allocations`, que so existe em imagem shared).
const allocationCounter = foreign.symbolAddress("_ntsc_memory_snapshot_allocations");
const names = [
  "key00",
  "key01",
  "key02",
  "key03",
  "key04",
  "key05",
  "key06",
  "key07",
  "key08",
  "key09",
  "key10",
  "key11",
  "key12",
  "key13",
  "key14",
  "key15",
  "key16",
  "key17",
  "key18",
  "key19",
  "key20",
  "key21",
  "key22",
  "key23",
  "key24",
  "key25",
  "key26",
  "key27",
  "key28",
  "key29",
  "key30",
  "key31",
  "key32",
  "key33",
  "key34",
  "key35",
  "key36",
  "key37",
  "key38",
  "key39",
  "key40",
  "key41",
  "key42",
  "key43",
  "key44",
  "key45",
  "key46",
  "key47",
  "key48",
  "key49",
] as const;

function build(seed: number): Record<string, number> {
  const out: Record<string, number> = {};
  let i = 0;
  while (i < names.length) {
    out[names[i]!] = seed + i;
    i += 1;
  }
  return out;
}

const warm = build(0);
const before = mem.readUsize(allocationCounter, 0);
let checksum = 0;
let objects = 0;
while (objects < 1000) {
  const table = build(objects);
  checksum += table["key00"]! + table["key49"]!;
  objects += 1;
}
const delta = mem.readUsize(allocationCounter, 0) - before;
let expected = 0;
let seed = 0;
while (seed < 1000) {
  expected += seed + (seed + 49);
  seed += 1;
}

let probeResult = 0;
if (checksum === expected) probeResult += 1;
if (delta <= 1050) probeResult += 2;
if (warm["key07"] === 7) probeResult += 4;

@abi("value", "raw-return")
function ntsc_gc_shared_expando_cost_probe_result(): i32 {
  return probeResult;
}
@abi("value", "raw-return")
function ntsc_gc_shared_expando_cost_delta(): i32 {
  return delta;
}
