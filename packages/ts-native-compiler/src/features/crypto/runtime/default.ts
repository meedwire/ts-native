/** The default export of native:crypto: one object with every name, so it is woven only for a source that imports it. */
import {
  __ntsc_crypto_Hash, __ntsc_crypto_Hmac, __ntsc_crypto_createHash, __ntsc_crypto_createHmac,
  __ntsc_crypto_getHashes, __ntsc_crypto_randomBytes, __ntsc_crypto_randomUUID, __ntsc_crypto_randomInt, __ntsc_crypto_timingSafeEqual, __ntsc_crypto_getFips,
} from "./index";
import { __ntsc_crypto_KeyObject, __ntsc_crypto_X509Certificate } from "./x509";
import {
  __ntsc_crypto_Cipheriv, __ntsc_crypto_createCipheriv, __ntsc_crypto_createDecipheriv, __ntsc_crypto_getCiphers,
  __ntsc_crypto_publicEncrypt,
} from "./cipher";
import { __ntsc_crypto_Sign, __ntsc_crypto_Verify, __ntsc_crypto_createSign, __ntsc_crypto_createVerify } from "./sign";
import { __ntsc_crypto_scryptSync } from "./scrypt";
import { __ntsc_crypto_constants } from "./constants";

const __ntsc_crypto = {
  Hash: __ntsc_crypto_Hash,
  KeyObject: __ntsc_crypto_KeyObject,
  X509Certificate: __ntsc_crypto_X509Certificate,
  Cipheriv: __ntsc_crypto_Cipheriv,
  createCipheriv: __ntsc_crypto_createCipheriv,
  createDecipheriv: __ntsc_crypto_createDecipheriv,
  getCiphers: __ntsc_crypto_getCiphers,
  publicEncrypt: __ntsc_crypto_publicEncrypt,
  Sign: __ntsc_crypto_Sign,
  Verify: __ntsc_crypto_Verify,
  createSign: __ntsc_crypto_createSign,
  createVerify: __ntsc_crypto_createVerify,
  Hmac: __ntsc_crypto_Hmac,
  createHash: __ntsc_crypto_createHash,
  createHmac: __ntsc_crypto_createHmac,
  getHashes: __ntsc_crypto_getHashes,
  randomBytes: __ntsc_crypto_randomBytes,
  randomUUID: __ntsc_crypto_randomUUID,
  randomInt: __ntsc_crypto_randomInt,
  scryptSync: __ntsc_crypto_scryptSync,
  timingSafeEqual: __ntsc_crypto_timingSafeEqual,
  getFips: __ntsc_crypto_getFips,
  constants: __ntsc_crypto_constants,
};
export default __ntsc_crypto;
