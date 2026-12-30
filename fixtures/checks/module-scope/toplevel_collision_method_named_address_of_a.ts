class Places { addressOf(folder: string, name: string): string { return folder + name; } }
const places = new Places();

function name(text: string): string { return text + "!"; }

export function other(): string {
  const at = (name: string): string => places.addressOf("/", name);
  return name("a") + " " + at("b") + " " + places.addressOf("/", name("c"));
}
