/** Which PEM files hold a Linux system's authorities. Without I/O: the caller reads, so any system tests the rule. */

/** One file with them all, as each distribution writes it. */
const BUNDLES = [
  "/etc/ssl/certs/ca-certificates.crt", // Debian, Ubuntu, Alpine, Arch
  "/etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem", // Fedora, Red Hat
  "/etc/pki/tls/certs/ca-bundle.crt", // older Red Hat
  "/etc/ssl/ca-bundle.pem", // SUSE
  "/etc/ssl/cert.pem", // Alpine without ca-certificates, OpenSSL's own default
];
const DIRECTORY = "/etc/ssl/certs";

export interface SystemFiles {
  /** The content, null when it cannot be read. */
  read(path: string): string | null;
  /** The names in a directory, none when it cannot be read. */
  list(path: string): string[];
  /** An environment variable, "" when not set. */
  variable(name: string): string;
}

function everyFile(files: SystemFiles, directories: string): string[] {
  const out: string[] = [];
  for (const directory of directories.split(":")) {
    if (directory === "") continue;
    for (const name of files.list(directory)) {
      const text = files.read(directory + "/" + name);
      if (text !== null) out.push(text);
    }
  }
  return out;
}

/** The variables name what to trust in place of the system's. */
export function systemReplaced(variable: (name: string) => string): boolean {
  return variable("SSL_CERT_FILE") !== "" || variable("SSL_CERT_DIR") !== "";
}

/**
 * The PEM texts to trust. SSL_CERT_FILE and SSL_CERT_DIR (OpenSSL's, a list of directories) replace the system's: one that names nothing
 * readable leaves no authority, it never falls back to another place.
 */
export function systemBundle(files: SystemFiles): string[] {
  const file = files.variable("SSL_CERT_FILE");
  const directories = files.variable("SSL_CERT_DIR");
  if (systemReplaced(files.variable)) {
    const named = file === "" ? null : files.read(file);
    return (named === null ? [] : [named]).concat(everyFile(files, directories));
  }
  for (const path of BUNDLES) {
    const text = files.read(path);
    if (text !== null && text.includes("-----BEGIN CERTIFICATE-----")) return [text];
  }
  return everyFile(files, DIRECTORY);
}
