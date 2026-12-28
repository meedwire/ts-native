// Ids of apps and names of stores are names of folders and files: what could leave the folder of the app is refused.

const ALLOWED = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-.";

export function checkName(name: string, what: string): string {
  let allowed = name !== "" && name.charAt(0) !== ".";
  for (let i = 0; allowed && i < name.length; i++) allowed = ALLOWED.includes(name.charAt(i));
  if (!allowed) throw new Error("native-app: " + what + " takes letters, numbers, '.', '_' and '-', and does not start with '.': \"" + name + "\"");
  return name;
}

export function noId(): never { throw new Error("native-app: this program has no app id; pass one, as dataFolder(\"com.company.app\")"); }
