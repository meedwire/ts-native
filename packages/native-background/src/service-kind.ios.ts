// iOS keeps an app running only while it plays or records sound, follows the place of the person or talks to a device of Bluetooth.
export interface Unavailable {
  "camera": "iOS takes the camera from an app that leaves the front: there is no service of this kind";
  "phone-call": "iOS opens an app for a call only by a push of PushKit: there is no service of this kind";
  "data-sync": "iOS does not keep an app running to copy data: use registration.sync of the service worker";
  "media-processing": "iOS does not keep an app running to convert media: use registration.sync of the service worker";
  "health": "iOS does not keep an app running for health data: use PeriodicSync";
  "remote-messaging": "iOS does not keep an app running for messages: use BackgroundPush";
}
