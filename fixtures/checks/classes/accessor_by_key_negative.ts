class Headers {
  get a(): string { return "a"; }
  b = "b";
}
export function read(headers: Headers, key: "a" | "b"): string { return headers[key]; }
