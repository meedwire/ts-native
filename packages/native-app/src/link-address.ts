// An address that the system hands to the app comes from anyone: it has a scheme, and no space or control character.

const SCHEME = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+-.";

export function isAppLink(address: string): boolean {
  const end = address.indexOf(":");
  if (end < 1) return false;
  for (let i = 0; i < end; i++) if (!SCHEME.includes(address.charAt(i))) return false;
  for (let i = 0; i < address.length; i++) if (address.charCodeAt(i) <= 32 || address.charCodeAt(i) === 127) return false;
  return true;
}
