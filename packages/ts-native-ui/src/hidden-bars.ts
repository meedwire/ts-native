// Which bars of the system the app hid, for a host that is asked by the system instead of telling it (iOS).
export let statusHidden = false, navigationHidden = false;
export function hideBars(status: boolean, navigation: boolean, on: boolean): void {
  if (status) statusHidden = on;
  if (navigation) navigationHidden = on;
}
