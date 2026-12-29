/** Where the bytes of a view or of an ArrayBuffer are, for the files of this folder that do not weave Buffer. */
interface __NtscBufferPlaced {
  __ntsc_address: number;
}

export function __ntsc_buffer_bytes_address(view: ArrayBufferView | ArrayBuffer): number {
  return (view as unknown as __NtscBufferPlaced).__ntsc_address;
}
