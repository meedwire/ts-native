import { console } from "native:console";
import { foreign, type ptr, type usize, type i32 } from "native:ffi";
import { abi } from "native:ffi";
import { mem } from "native:mem";

const libc = foreign.lib("c");
const mmap = libc.fn<(
  a: usize, len: usize, prot: i32, flags: i32, fd: i32, off: i32,
) => ptr<"void">>("mmap");
const munmap = libc.fn<(a: ptr<"void">, len: usize) => i32>("munmap");
// start/arg/pthread_t are pointer-width — use ptr<"void"> (64-bit), NOT usize
// (which the FFI marshals as a 32-bit integer and would truncate addresses).
const pthread_create = libc.fn<(
  t: ptr<"void">, attr: usize, start: ptr<"void">, arg: ptr<"void">,
) => i32>("pthread_create");
const pthread_join = libc.fn<(t: ptr<"void">, ret: usize) => i32>("pthread_join");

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

const COUNTER_OFF = 8;

function worker(arg: usize): usize {
  let i = 0;
  while (i < 1000) {
    const cur = mem.readUsize(arg, COUNTER_OFF);
    mem.writeUsize(arg, COUNTER_OFF, cur + 1);
    i = i + 1;
  }
  return 0;
}
abi.c(worker);

const page = mapAnon(4096);
mem.writeUsize(page, COUNTER_OFF, 0);

const startAddr = foreign.addressOf(worker);
const rc = pthread_create(page, 0, startAddr, page);
pthread_join(mem.readUsize(page, 0), 0);

const final = mem.readUsize(page, COUNTER_OFF);
munmap(page, 4096);
console.log("A4_PTHREAD_COUNTER_DONE rc=" + rc + " counter=" + final);
