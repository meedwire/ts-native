// Android: the preferences of the app, encrypted with a key that never leaves the keystore of the system, and only this app has.
import { activity } from "android:app";
import { Context, type SharedPreferences, type SharedPreferences_Editor } from "android:android.content";
import { KeyGenParameterSpec_Builder, KeyProperties } from "android:android.security.keystore";
import { Base64 } from "android:android.util";
import { KeyStore, type Key } from "android:java.security";
import { Cipher, KeyGenerator } from "android:javax.crypto";
import { GCMParameterSpec } from "android:javax.crypto.spec";

const KEYS = "AndroidKeyStore", IV = 12, TAG = 128;

function present<T>(value: T | null, what: string): T {
  if (value === null) throw new Error("native-secrets: Android has no " + what);
  return value;
}
function kept(service: string): SharedPreferences { return present(activity.getSharedPreferences(service, Context.MODE_PRIVATE), "preferences"); }
function keyOf(service: string): Key | null {
  const store = present(KeyStore.getInstance(KEYS), "keystore");
  store.load(null);
  return store.getKey(service, null);
}
function newKey(service: string): Key {
  const about = new KeyGenParameterSpec_Builder(service, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT);
  about.setBlockModes([KeyProperties.BLOCK_MODE_GCM]);
  about.setEncryptionPaddings([KeyProperties.ENCRYPTION_PADDING_NONE]);
  const maker = present(KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYS), "maker of keys");
  maker.init(about.build());
  return present(maker.generateKey(), "new key");
}
function cipher(): Cipher { return present(Cipher.getInstance("AES/GCM/NoPadding"), "cipher"); }

export function readSecret(service: string, account: string): string | undefined {
  const written = kept(service).getString(account, null);
  if (written === null) return undefined;
  // Without the key, as in a copy of the settings brought from another device, nothing can ever read it: there is no secret.
  const key = keyOf(service);
  if (key === null) return undefined;
  const all = present(Base64.decode(written, Base64.DEFAULT), "text of the secret"), open = cipher();
  open.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG, all, 0, IV));
  return new TextDecoder().decode(present(open.doFinal(all, IV, all.length - IV), "secret"));
}
function commit(editor: SharedPreferences_Editor | null, what: string): void {
  if (editor?.commit() !== true) throw new Error("native-secrets: could not " + what + " a secret");
}
export function writeSecret(service: string, account: string, value: string): void {
  const close = cipher();
  close.init(Cipher.ENCRYPT_MODE, keyOf(service) ?? newKey(service));
  const iv = present(close.getIV(), "initial value"), shut = present(close.doFinal(new TextEncoder().encode(value)), "encrypted secret");
  if (iv.length !== IV) throw new Error("native-secrets: an initial value of " + iv.length + " bytes");
  const all = new Uint8Array(IV + shut.length);
  all.set(iv, 0);
  all.set(shut, IV);
  commit(present(kept(service).edit(), "editor of preferences").putString(account, Base64.encodeToString(all, Base64.NO_WRAP)), "write");
}
export function removeSecret(service: string, account: string): boolean {
  const all = kept(service);
  if (!all.contains(account)) return false;
  commit(present(all.edit(), "editor of preferences").remove(account), "remove");
  return true;
}
