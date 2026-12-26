/** Where a thread keeps the address of its instance on x86_64: a word of the image's own (Linux). arm64 needs none. */
"use raw";

export function threadPlace(): number {
  return 1;
}
