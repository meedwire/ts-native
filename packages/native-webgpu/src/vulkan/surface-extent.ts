// True when the requested Android window dimensions supersede the reported extent.
export function useConfiguredExtent(
  fromConfigure: boolean, transform: number, width: number, height: number,
  reportedWidth: number, reportedHeight: number,
  minWidth: number, minHeight: number, maxWidth: number, maxHeight: number,
): boolean {
  if (!fromConfigure || transform !== 1) return false;
  if (width === reportedWidth && height === reportedHeight) return false;
  return width >= minWidth && width <= maxWidth && height >= minHeight && height <= maxHeight;
}
