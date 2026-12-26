// macOS: the keychain, which gives a secret only to the program that wrote it.
import "native:string";
import { foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { NSData, NSMutableDictionary, NSNumber } from "apple:Foundation";
import {
  SecItemAdd, SecItemDelete, SecItemUpdate, errSecItemNotFound, kSecAttrAccount, kSecAttrService, kSecClass, kSecClassGenericPassword, kSecReturnData, kSecValueData,
} from "apple:Security";

// The answer comes in a place of memory, which `apple:` does not cross.
const securityC = foreign.lib("c");
const itemRead = securityC.fn<(query: ptr, out: ptr) => i32>("SecItemCopyMatching");
const placeMake = securityC.fn<(count: usize, size: usize) => ptr>("calloc");
const placeFree = securityC.fn<(at: ptr) => void>("free");

function itemOf(service: string, account: string): NSMutableDictionary {
  const item = NSMutableDictionary.dictionary();
  item.setObjectForKey(kSecClassGenericPassword, kSecClass);
  item.setObjectForKey(service, kSecAttrService);
  item.setObjectForKey(account, kSecAttrAccount);
  return item;
}
function refused(what: string, status: number): Error { return new Error("keychain: could not " + what + " (" + status + ")"); }

export function readSecret(service: string, account: string): string | undefined {
  const query = itemOf(service, account), place = placeMake(1, 8);
  query.setObjectForKey(NSNumber.numberWithBool(true), kSecReturnData);
  const status = itemRead(query.nativeReference, place), found = mem.readPtr(place, 0);
  placeFree(place);
  if (status === errSecItemNotFound) return undefined;
  if (status !== 0) throw refused("read", status);
  return new TextDecoder("utf-8", { fatal: true }).decode(NSData.nativeWrap(found).nativeValue);
}

export function writeSecret(service: string, account: string, value: string): void {
  const query = itemOf(service, account), changes = NSMutableDictionary.dictionary();
  const data = new TextEncoder().encode(value);
  changes.setObjectForKey(data, kSecValueData);
  let status = SecItemUpdate(query, changes);
  if (status === errSecItemNotFound) {
    query.setObjectForKey(data, kSecValueData);
    status = SecItemAdd(query, null);
  }
  if (status !== 0) throw refused("write", status);
}

export function removeSecret(service: string, account: string): boolean {
  const status = SecItemDelete(itemOf(service, account));
  if (status !== 0 && status !== errSecItemNotFound) throw refused("delete", status);
  return status === 0;
}
