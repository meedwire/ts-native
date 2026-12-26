import { MKMapCamera, MKMapView } from "apple:MapKit";
import { nativeView } from "@meedwire/ts-native-ui/native";

export const WorldMap = nativeView({
  create: () => MKMapView.new(),
  update: (map, props: { latitude: number; longitude: number; meters: number }) => {
    const center = { latitude: props.latitude, longitude: props.longitude };
    map.camera = MKMapCamera.cameraLookingAtCenterCoordinateFromDistancePitchHeading(center, props.meters, 0, 0);
  },
});
