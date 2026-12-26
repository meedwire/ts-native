import "native:string";

const KINDS = ["https:", "http:", "mailto:", "tel:", "sms:"];

/** One of the kinds that only show something, and no space or control character. */
export function isWebAddress(address: string): boolean {
  const end = address.indexOf(":") + 1;
  if (!KINDS.includes(address.slice(0, end).toLowerCase()) || address.length === end) return false;
  for (let i = 0; i < address.length; i++) if (address.charCodeAt(i) <= 32) return false;
  return true;
}
