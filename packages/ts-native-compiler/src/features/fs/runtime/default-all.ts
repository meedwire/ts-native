/** The default export of native:fs with every name there is, for a source that uses one of them that default.ts does not have, or takes the object whole. */
import { __ntsc_fs } from "./default.ts";
import { __ntsc_fs_access, __ntsc_fs_accessSync } from "./access.ts";
import { __ntsc_fs_copyFile, __ntsc_fs_copyFileSync } from "./copy-file.ts";
import { __ntsc_fs_cp, __ntsc_fs_cpSync } from "./cp.ts";
import { __ntsc_fs_read, __ntsc_fs_write, __ntsc_fs_fsync, __ntsc_fs_ftruncate, __ntsc_fs_truncate } from "./descriptors.ts";
import { __ntsc_fs_exists } from "./exists.ts";
import { __ntsc_fs_link, __ntsc_fs_linkSync, __ntsc_fs_readlink, __ntsc_fs_readlinkSync, __ntsc_fs_realpath, __ntsc_fs_realpathSync, __ntsc_fs_symlink, __ntsc_fs_symlinkSync } from "./links.ts";
import { __ntsc_fs_mkdtemp, __ntsc_fs_mkdtempSync } from "./mkdtemp.ts";
import { __ntsc_fs_Dir, __ntsc_fs_opendir, __ntsc_fs_opendirSync } from "./opendir.ts";
import { __ntsc_fs_readv, __ntsc_fs_readvSync, __ntsc_fs_writev, __ntsc_fs_writevSync } from "./vectors.ts";

const __ntsc_fs_all = {
  ...__ntsc_fs,
  access: __ntsc_fs_access,
  accessSync: __ntsc_fs_accessSync,
  copyFile: __ntsc_fs_copyFile,
  copyFileSync: __ntsc_fs_copyFileSync,
  cp: __ntsc_fs_cp,
  cpSync: __ntsc_fs_cpSync,
  read: __ntsc_fs_read,
  write: __ntsc_fs_write,
  fsync: __ntsc_fs_fsync,
  ftruncate: __ntsc_fs_ftruncate,
  truncate: __ntsc_fs_truncate,
  exists: __ntsc_fs_exists,
  link: __ntsc_fs_link,
  linkSync: __ntsc_fs_linkSync,
  readlink: __ntsc_fs_readlink,
  readlinkSync: __ntsc_fs_readlinkSync,
  realpath: __ntsc_fs_realpath,
  realpathSync: __ntsc_fs_realpathSync,
  symlink: __ntsc_fs_symlink,
  symlinkSync: __ntsc_fs_symlinkSync,
  mkdtemp: __ntsc_fs_mkdtemp,
  mkdtempSync: __ntsc_fs_mkdtempSync,
  Dir: __ntsc_fs_Dir,
  opendir: __ntsc_fs_opendir,
  opendirSync: __ntsc_fs_opendirSync,
  readv: __ntsc_fs_readv,
  readvSync: __ntsc_fs_readvSync,
  writev: __ntsc_fs_writev,
  writevSync: __ntsc_fs_writevSync,
};

export default __ntsc_fs_all;
