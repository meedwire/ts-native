/** `util.styleText`, woven only when a source imports it. The codes and the nesting are Node's (lib/util.js, lib/internal/util/inspect.js). */
import { __ntsc_process_env_value } from "native:process";
import { __NTSC_UTIL_TERMINAL_HAS_COLORS, __ntsc_util_is_terminal } from "./tty.ts";

interface __NtscStyleTextOptions {
  validateStream?: boolean;
  stream?: { readonly fd: number };
}

/** Each style with the code that begins it and the one that ends it. */
const __NTSC_STYLE_NAMES = ["reset", "bold", "dim", "italic", "underline", "blink", "inverse", "hidden", "strikethrough", "doubleunderline",
  "black", "red", "green", "yellow", "blue", "magenta", "cyan", "white", "bgBlack", "bgRed", "bgGreen", "bgYellow", "bgBlue", "bgMagenta", "bgCyan", "bgWhite",
  "framed", "overlined", "gray", "redBright", "greenBright", "yellowBright", "blueBright", "magentaBright", "cyanBright", "whiteBright",
  "bgGray", "bgRedBright", "bgGreenBright", "bgYellowBright", "bgBlueBright", "bgMagentaBright", "bgCyanBright", "bgWhiteBright",
  "grey", "blackBright", "bgGrey", "bgBlackBright", "faint", "crossedout", "strikeThrough", "crossedOut", "conceal", "swapColors", "swapcolors", "doubleUnderline"];
const __NTSC_STYLE_OPEN = [0, 1, 2, 3, 4, 5, 7, 8, 9, 21, 30, 31, 32, 33, 34, 35, 36, 37, 40, 41, 42, 43, 44, 45, 46, 47, 51, 53, 90, 91, 92, 93, 94, 95, 96, 97,
  100, 101, 102, 103, 104, 105, 106, 107, 90, 90, 100, 100, 2, 9, 9, 9, 8, 7, 7, 21];

function __ntsc_style_close(open: number): number {
  if (open === 0) return 0;
  if (open <= 2) return 22;
  if (open < 10) return open + 20;
  if (open === 21) return 24;
  if (open === 51) return 54;
  if (open === 53) return 55;
  return open < 40 || (open >= 90 && open < 100) ? 39 : 49;
}

function __ntsc_style_code(code: number): string {
  return "\u001b[" + code + "m";
}

function __ntsc_style_env(name: string): string {
  return __ntsc_process_env_value(name) ?? "";
}

/** Node's TeamCity rule: 9.x with a number after it, or two digits and more. */
function __ntsc_style_teamcity(version: string): boolean {
  const parts = version.split(".");
  if (parts.length < 2) return false;
  const major = parts[0]!;
  if (major === "9") return parts.length > 2 && Number(parts[1]) > 0;
  return major.byteLength >= 2 && major >= "0" && Number(major) >= 0;
}

/** Whether what is known of the terminal in the environment has more than two colors (lib/internal/tty.js, getColorDepth). */
function __ntsc_style_environment(): boolean {
  const force = __ntsc_process_env_value("FORCE_COLOR");
  if (force !== undefined) return force === "" || force === "1" || force === "true" || force === "2" || force === "3";
  const term = __ntsc_style_env("TERM");
  if (__ntsc_process_env_value("NODE_DISABLE_COLORS") !== undefined || __ntsc_process_env_value("NO_COLOR") !== undefined || term === "dumb") return false;
  if (__NTSC_UTIL_TERMINAL_HAS_COLORS || __ntsc_style_env("TMUX") !== "") return true;
  if (__ntsc_process_env_value("TF_BUILD") !== undefined && __ntsc_process_env_value("AGENT_NAME") !== undefined) return true;
  if (__ntsc_process_env_value("CI") !== undefined) {
    for (const name of ["APPVEYOR", "BUILDKITE", "CIRCLECI", "DRONE", "GITEA_ACTIONS", "GITHUB_ACTIONS", "GITLAB_CI", "TRAVIS"]) {
      if (__ntsc_process_env_value(name) !== undefined) return true;
    }
    return __ntsc_style_env("CI_NAME") === "codeship";
  }
  const teamcity = __ntsc_process_env_value("TEAMCITY_VERSION");
  if (teamcity !== undefined) return __ntsc_style_teamcity(teamcity);
  if (["iTerm.app", "HyperTerm", "MacTerm", "Apple_Terminal"].includes(__ntsc_style_env("TERM_PROGRAM"))) return true;
  if (__ntsc_style_env("COLORTERM") !== "") return true;
  const lower = term.toLowerCase();
  if (["cons25", "console", "cygwin", "dtterm", "eterm", "gnome", "hurd", "jfbterm", "konsole", "kterm", "mlterm", "mosh", "putty", "st", "terminator"].includes(lower)) return true;
  for (const part of ["ansi", "color", "linux", "direct"]) if (lower.includes(part)) return true;
  for (const start of ["rxvt", "screen", "xterm", "vt100", "vt220"]) if (lower.startsWith(start)) return true;
  return false;
}

function __ntsc_style_shown(stream: { readonly fd: number } | undefined): boolean {
  if (__ntsc_process_env_value("FORCE_COLOR") !== undefined) return __ntsc_style_environment();
  return __ntsc_util_is_terminal(stream === undefined ? 1 : stream.fd) && __ntsc_style_environment();
}

/** `text`, where each end of the style begins it again: a style inside another does not end the outer one. Bold and dim have the same end, so it stays. */
function __ntsc_style_reopen(text: string, open: number): string {
  const end = __ntsc_style_code(__ntsc_style_close(open)), again = open === 1 || open === 2 ? end + __ntsc_style_code(open) : __ntsc_style_code(open);
  const size = end.byteLength;
  let out = "", kept = 0, at = text.byteIndexOf(end);
  while (at >= 0 && at + size < text.byteLength) {
    out += text.byteSlice(kept, at) + again;
    kept = at + size;
    at = text.byteIndexOf(end, kept);
  }
  return out + text.byteSlice(kept);
}

export function __ntsc_util_styleText(format: string | readonly string[], text: string, options?: __NtscStyleTextOptions): string {
  const names: readonly string[] = typeof format === "string" ? [format] : format;
  const plain = options?.validateStream !== false && !__ntsc_style_shown(options?.stream);
  let before = "", inside = text, after = "";
  for (const name of names) {
    if (name === "none") continue;
    const at = __NTSC_STYLE_NAMES.indexOf(name);
    if (at < 0) throw new TypeError("The argument 'format' must be one of the styles of util.inspect.colors. Received '" + name + "'");
    if (plain) continue;
    const open = __NTSC_STYLE_OPEN[at]!;
    before += __ntsc_style_code(open);
    inside = __ntsc_style_reopen(inside, open);
    after = __ntsc_style_code(__ntsc_style_close(open)) + after;
  }
  return plain ? text : before + inside + after;
}

export { __ntsc_util_styleText as styleText };
