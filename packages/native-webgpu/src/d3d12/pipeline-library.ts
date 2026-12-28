// The pipelines the driver compiled, kept in a file between two runs of the program: the driver of an Intel takes tens of ms for each, and
// reads one back in almost nothing. What another card or another version of the driver left, Direct3D refuses, and a new library starts.
import { mem } from "native:mem";
import { win32FileBytes, win32WriteFile } from "@meedwire/native-win32/files";
import { win32PagesAlloc, win32PagesFree } from "@meedwire/native-win32/memory";
import { withWide } from "@meedwire/native-win32/text";
import { d3ComQueryInterface, d3ComRelease, d3DeviceCreatePipelineLibrary, d3LibraryBytes, d3LibraryLoadGraphics, d3LibrarySerialize, d3LibraryStore, d3Mark, d3ReadHandle, d3Release, d3Temp, d3TempGuid } from "./d3d.ts";
import { D3D12_PSO_DESC_SIZE, D3D12_PSO_INPUT_LAYOUT, D3D12_PSO_PS, D3D12_PSO_ROOT_SIGNATURE, D3D12_PSO_VS, IID_ID3D12_DEVICE1, IID_ID3D12_PIPELINE_LIBRARY, IID_ID3D12_PIPELINE_STATE } from "./layout.ts";

// More than this is not what one program compiles: it is not read.
const LIBRARY_MOST_BYTES = 32 << 20;
let libraryFile = "";
// Where the pipelines are kept: said before the device is created. Without it they last as long as the process.
export function keepPipelinesIn(path: string): void { libraryFile = path; }

export class D3D12PipelineLibrary {
  handle = 0;
  // How many came from the file, and whether there are others it does not have.
  found = 0;
  changed = false;
  // What the file had: the library reads from it for as long as it lives.
  private data = 0;

  constructor(device: number) {
    if (libraryFile === "") return;
    const mark = d3Mark(), out = d3Temp(8);
    // Before Windows 10 1607 there is none, and some drivers have none: the pipelines are compiled every time, and that is all.
    if (d3ComQueryInterface(device, d3TempGuid(IID_ID3D12_DEVICE1), out) >= 0) {
      const device1 = d3ReadHandle(out), { address, bytes } = win32FileBytes(libraryFile, LIBRARY_MOST_BYTES), iid = d3TempGuid(IID_ID3D12_PIPELINE_LIBRARY);
      if (address !== 0 && d3DeviceCreatePipelineLibrary(device1, address, bytes, iid, out) >= 0) {
        this.handle = d3ReadHandle(out);
        this.data = address;
      } else {
        if (address !== 0) win32PagesFree(address);
        if (d3DeviceCreatePipelineLibrary(device1, 0, 0, iid, out) >= 0) this.handle = d3ReadHandle(out);
      }
      d3ComRelease(device1);
    }
    d3Release(mark);
  }

  // The pipeline of a description, 0 when the library does not have it.
  load(name: string, description: number): number {
    if (this.handle === 0) return 0;
    const mark = d3Mark(), out = d3Temp(8), iid = d3TempGuid(IID_ID3D12_PIPELINE_STATE);
    const pipeline = withWide(name, (wide: number): boolean => d3LibraryLoadGraphics(this.handle, wide, description, iid, out) >= 0) ? d3ReadHandle(out) : 0;
    d3Release(mark);
    if (pipeline !== 0) this.found += 1;
    return pipeline;
  }
  store(name: string, pipeline: number): void {
    if (this.handle !== 0 && withWide(name, (wide: number): boolean => d3LibraryStore(this.handle, wide, pipeline) >= 0)) this.changed = true;
  }
  // Leaves in the file what was compiled since the last time.
  save(): void {
    if (!this.changed) return;
    this.changed = false;
    const bytes = d3LibraryBytes(this.handle), room = bytes > 0 && bytes <= LIBRARY_MOST_BYTES ? win32PagesAlloc(bytes) : 0;
    if (room === 0) return;
    if (d3LibrarySerialize(this.handle, room, bytes) >= 0) win32WriteFile(libraryFile, room, bytes);
    win32PagesFree(room);
  }
  close(): void {
    if (this.handle !== 0) d3ComRelease(this.handle);
    if (this.data !== 0) win32PagesFree(this.data);
    this.handle = 0;
    this.data = 0;
  }
}

function d3SumOf(address: number, bytes: number, from: number): number {
  let sum = from;
  for (let i = 0; i < bytes; i += 4) sum = (sum * 31 + mem.readU32(address, i)) % 4294967296;
  return sum;
}
// What a pipeline is called in the library: the checksums that the DXBC of its stages carry, and a sum of the rest of the DESCRIPTION. One that
// has the name of another is refused by Direct3D, which compares the two.
export function d3PipelineName(description: number, elements: number, elementBytes: number): string {
  const mark = d3Mark(), plain = d3Temp(D3D12_PSO_DESC_SIZE);
  mem.copy(plain, description, D3D12_PSO_DESC_SIZE);
  for (const field of [D3D12_PSO_ROOT_SIGNATURE, D3D12_PSO_VS, D3D12_PSO_PS, D3D12_PSO_INPUT_LAYOUT]) mem.writeUsize(plain, field, 0);
  let name = "" + d3SumOf(plain, D3D12_PSO_DESC_SIZE, 7);
  d3Release(mark);
  // The name of each element is at an address, in its first 8 bytes.
  for (let at = 0; at < elementBytes; at += 32) name += "-" + d3SumOf(elements + at + 8, 24, 7);
  for (const field of [D3D12_PSO_VS, D3D12_PSO_PS]) {
    const code = mem.readUsize(description, field);
    if (code !== 0) for (let i = 4; i < 20; i += 4) name += "-" + mem.readU32(code, i);
  }
  return name;
}
