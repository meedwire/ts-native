import { console } from "native:console";
import { foreign, type ptr, type usize, type i32 } from "native:ffi";
import { mem } from "native:mem";

const libc = foreign.lib("c");
const mmap = libc.fn<(
  addr: usize,
  length: usize,
  prot: i32,
  flags: i32,
  fd: i32,
  offset: i32,
) => ptr<"void">>("mmap");
const munmap = libc.fn<(addr: ptr<"void">, length: usize) => i32>("munmap");

// MAP_ANONYMOUS nao tem o mesmo valor nos dois SOs: 0x20 no Linux/Android e
// 0x1000 no Darwin. Fixar o do macOS fazia o mmap devolver -1 no device ARM32
// (fd=-1 sem MAP_ANONYMOUS = EBADF) e o write seguinte batia em -1: a fixture
// morria com SIGSEGV e parecia falha de pthread/mem, quando era so a flag.
// Sem constante de plataforma em tempo de compilacao, tenta Linux e cai no Darwin.
const MAP_PRIVATE = 0x02;
const MAP_ANON_LINUX = 0x20;
const MAP_ANON_DARWIN = 0x1000;
function mapAnon(len: usize): ptr<"void"> {
  const viaLinux = mmap(0, len, 3, MAP_PRIVATE | MAP_ANON_LINUX, -1, 0);
  if (mem.addr(viaLinux) !== -1) return viaLinux;
  return mmap(0, len, 3, MAP_PRIVATE | MAP_ANON_DARWIN, -1, 0);
}
const a = mapAnon(4096);
const b = mapAnon(4096);

mem.fill(a, 0xAB, 4096);
mem.copy(b, a, 4096);

let ok = 1;
if (mem.readU8(b, 0) !== 0xAB) ok = 0;
if (mem.readU8(b, 2048) !== 0xAB) ok = 0;
if (mem.readU8(b, 4095) !== 0xAB) ok = 0;
if (mem.readU32(b, 100) !== 0xABABABAB) ok = 0;

munmap(a, 4096);
munmap(b, 4096);
console.log("MEM_MMAP_FILL_COPY_DONE ok=" + ok);
