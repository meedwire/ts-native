import "native:string";

/** Said to the launcher by the app that wants to open again: it waits for the app to close. */
export const AGAIN = "--native-updates-again";

/** What comes after the program in the line that opened this one, as it was written: the app gets the same. */
export function argumentsOf(line: string): string {
  if (line.startsWith("\"")) {
    const end = line.indexOf("\"", 1);
    return end < 0 ? "" : line.slice(end + 1).trim();
  }
  const space = line.indexOf(" ");
  return space < 0 ? "" : line.slice(space + 1).trim();
}
