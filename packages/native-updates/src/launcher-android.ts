// The launcher of Android: the library that the Activity loads. It opens the version of the moment, another library, and gives its functions to Java.
// The two are one process: nobody is left to watch, and a version that falls is seen when the app opens again. So one opening that was cut is enough here.
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u32, utf8 } from "native:ffi";
import { JSON } from "native:json";
import { mem } from "native:mem";
import "native:string";
import type { DeviceState, Installed } from "./device.ts";
import { LIBRARY } from "./library.ts";
import { type End, launch, type Shipped, type System } from "./launch.ts";
import { giveNatives, textAt } from "./natives.android.ts";
import { readSaved, writeSaved } from "./state-file-android.ts";

const dl = foreign.lib("dl"), c = foreign.lib("c");
const open = dl.fn<(path: utf8, how: i32) => ptr>("dlopen");
const find = dl.fn<(library: ptr, name: utf8) => ptr>("dlsym");
const why = dl.fn<() => string>("dlerror");
const whose = dl.fn<(address: ptr, about: ptr) => i32>("dladdr");
const give = c.fn<(name: utf8, value: utf8, over: i32) => i32>("setenv");
const person = c.fn<() => u32>("getuid");
const room = c.fn<(bytes: i32) => ptr>("malloc");
const log = foreign.lib("log").fn<(priority: i32, tag: utf8, text: utf8) => i32>("__android_log_write");
const envOf = foreign.table("vtable", { receiver: 0 }).fn<(vm: ptr, into: ptr, version: i32) => i32>(6);
const loaded = foreign.indirect<(vm: ptr, reserved: ptr) => i32>();

const NOW = 2, ERROR = 6, JNI_1_6 = 0x00010006, IDS_OF_A_PERSON = 100000;
let shipped: Shipped | null = null, version = 0;

/** The program of the launcher says this, once: what the installer brought. */
export function shipping(one: Shipped): void { shipped = one; }

// Only an address of this library, to ask where it is: a library cannot take the address of a function it exports, as `JNI_OnLoad`.
function native_updates_here(): void {}
abi.c(native_updates_here);

/** `/…/base.apk!`, or the folder where the installer left the libraries. */
function installedAt(): string {
  const about = room(32);
  whose(foreign.addressOf(native_updates_here), about);
  const own = textAt(mem.readUsize(about)), cut = own.indexOf("!/");
  return cut < 0 ? own.slice(0, own.lastIndexOf("/")) : own.slice(0, cut + 1);
}

class Android implements System {
  readonly cuts = 1;
  constructor(private readonly updates: string, private readonly vm: ptr, private readonly reserved: ptr) {}
  load(): DeviceState | null { return readSaved(this.updates); }
  save(state: DeviceState): void { writeSaved(this.updates, state); }
  run({ folder }: Installed): End {
    const files = folder === "" ? "" : this.updates + "/" + folder;
    // Where the pictures of the version are; empty, in the app file.
    give("TS_NATIVE_APP_FILES", files, 1);
    const library = open(files === "" ? LIBRARY : files + "/" + LIBRARY, NOW);
    if (mem.addr(library) === 0) {
      log(ERROR, "ts-native", "a version did not open: " + why());
      return { how: "missing", code: 1 };
    }
    const start = find(library, "JNI_OnLoad"), cell = room(8);
    version = mem.addr(start) === 0 ? JNI_1_6 : loaded(start, this.vm, this.reserved);
    envOf(this.vm, cell, JNI_1_6);
    return version < 0 || giveNatives(mem.readPtr(cell), library) === 0 ? { how: "missing", code: 2 } : { how: "open" };
  }
}

function JNI_OnLoad(vm: ptr, reserved: ptr): i32 {
  if (shipped === null) return -1;
  // Each person of the device has a folder of the app.
  const updates = "/data/user/" + Math.floor(person() / IDS_OF_A_PERSON) + "/" + shipped.id + "/files/updates";
  give("NATIVE_UPDATES_FOLDER", updates, 1);
  give("NATIVE_UPDATES_INSTALLED", installedAt(), 1);
  give("NATIVE_UPDATES_SHIPPED", JSON.stringify(shipped), 1);
  return launch(shipped.version, new Android(updates, vm, reserved)) === 0 ? version : -1;
}
abi.c(JNI_OnLoad);
