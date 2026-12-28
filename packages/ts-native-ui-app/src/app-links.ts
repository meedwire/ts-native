// What the addresses of an app (`myapp://...`) ask of each system when it is built. Who hears them is `native-app/links`.

// The ones that are of the system or of the web: an app that took one would answer for every page or file.
const TAKEN = ["http", "https", "file", "mailto", "tel", "sms", "content", "data", "javascript"];

export const isAppScheme = (scheme: string): boolean => /^[a-z][a-z0-9+.-]*$/.test(scheme) && !TAKEN.includes(scheme);

export function checkScheme(scheme: string): string {
  if (!isAppScheme(scheme)) throw new Error(`"scheme" has to be of the app, in lower case, as "myapp": ${JSON.stringify(scheme)}`);
  return scheme;
}

export function plistUrlTypes(id: string, scheme: string | undefined): string {
  if (scheme === undefined) return "";
  return `<key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>${id}</string><key>CFBundleURLSchemes</key><array><string>${checkScheme(scheme)}</string></array></dict></array>
`;
}
