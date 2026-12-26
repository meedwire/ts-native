import { console } from "native:console";
import { foreign, type ptr, type usize, type i32 } from "native:ffi";
import { abi } from "native:ffi";
import { mem } from "native:mem";

// Quatro threads OS de verdade, em paralelo, cada uma escrevendo NO SEU slot.
//
// Complementa abi_c_pthread_mmap_counter (uma thread): o que esta fixture
// protege e a capacidade de VARIAS threads simultaneas, verificada no P2.
// Sem contador compartilhado de proposito — incremento sem sincronizacao perde
// atualizacao por definicao, e um gate nao pode depender de corrida.
//
// Idioma obrigatorio, aprendido na marra:
//   - parametro de ponteiro declarado como `ptr<"void">` (largura de ponteiro).
//     `usize` marshala como inteiro de 32 bits e TRUNCA endereco em host 64 bits.
//   - deslocamento por `mem.addr(p) + off` (numero). `p + off` sobre um handle
//     de ponteiro compila (o tipo e `number`) mas vale NaN em runtime.

const libc = foreign.lib("c");
const mmap = libc.fn<(
  a: usize, len: usize, prot: i32, flags: i32, fd: i32, off: i32,
) => ptr<"void">>("mmap");
const munmap = libc.fn<(a: ptr<"void">, len: usize) => i32>("munmap");
const pthread_create = libc.fn<(
  t: ptr<"void">, attr: usize, start: ptr<"void">, arg: ptr<"void">,
) => i32>("pthread_create");
const pthread_join = libc.fn<(t: ptr<"void">, ret: usize) => i32>("pthread_join");

// MAP_ANONYMOUS difere por SO: 0x20 no Linux/Android, 0x1000 no Darwin.
const MAP_PRIVATE = 0x02;
const MAP_ANON_LINUX = 0x20;
const MAP_ANON_DARWIN = 0x1000;
function mapAnon(len: usize): ptr<"void"> {
  const viaLinux = mmap(0, len, 3, MAP_PRIVATE | MAP_ANON_LINUX, -1, 0);
  if (mem.addr(viaLinux) !== -1) return viaLinux;
  return mmap(0, len, 3, MAP_PRIVATE | MAP_ANON_DARWIN, -1, 0);
}

// Layout da pagina: [0..31] quatro pthread_t | [64..95] resultado por thread
//.
const OFF_TID = 0;
const OFF_RESULT = 64;
const WORK = 5000;

// Cada thread recebe o endereco do SEU slot como argumento e escreve no
// offset 0. Nada compartilhado, nada atomico: o gate e determinista.
function worker(arg: usize): usize {
  let acc = 0;
  let i = 0;
  while (i < WORK) {
    acc = acc + 1;
    i = i + 1;
  }
  mem.writeUsize(arg, 0, acc);
  return 0;
}
abi.c(worker);

const page = mapAnon(4096);
const base = mem.addr(page);
let z = 0;
while (z < 4) {
  mem.writeUsize(base, OFF_RESULT + z * 8, 0);
  mem.writeUsize(base, OFF_TID + z * 8, 0);
  z = z + 1;
}

const start = foreign.addressOf(worker);
let created = 0;
let n = 0;
while (n < 4) {
  if (pthread_create(base + OFF_TID + n * 8, 0, start, base + OFF_RESULT + n * 8) === 0) created = created + 1;
  n = n + 1;
}

let joined = 0;
let j = 0;
while (j < 4) {
  if (pthread_join(mem.readUsize(base, OFF_TID + j * 8), 0) === 0) joined = joined + 1;
  j = j + 1;
}

let failures = 0;
let done = 0;
let k = 0;
while (k < 4) {
  const got = mem.readUsize(base, OFF_RESULT + k * 8);
  if (got === WORK) done = done + 1;
  else {
    failures = failures + 1;
    console.log("divergente slot=" + k + " got=" + got + " want=" + WORK);
  }
  k = k + 1;
}
if (created !== 4) { failures = failures + 1; console.log("divergente created=" + created); }
if (joined !== 4) { failures = failures + 1; console.log("divergente joined=" + joined); }

munmap(page, 4096);
console.log("created=" + created + " joined=" + joined + " concluidas=" + done);
console.log("failures=" + failures);
console.log("A4_PTHREAD_PARALLEL_DONE");
