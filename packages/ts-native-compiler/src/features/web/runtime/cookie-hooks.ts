/** Weak hooks: features/web/index.ts gives them a body when cookies.ts is woven; without it no request has a jar. */

/** The Cookie header for an address, or "". */
export function __ntsc_web_hook_cookies_for(_url: string): string { return ""; }
/** One Set-Cookie of an answer from an address. */
export function __ntsc_web_hook_cookies_keep(_url: string, _line: string): void {}
