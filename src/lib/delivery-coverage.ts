export interface DeliveryCoordinates {
  latitude: number;
  longitude: number;
}

interface DeliveryCoverageZipcode {
  code: string;
  isActive: boolean;
}

export function getDistanceKm(
  origin: DeliveryCoordinates | null | undefined,
  destination: DeliveryCoordinates | null | undefined
): number | null {
  if (
    !origin ||
    !destination ||
    !Number.isFinite(origin.latitude) ||
    !Number.isFinite(origin.longitude) ||
    !Number.isFinite(destination.latitude) ||
    !Number.isFinite(destination.longitude)
  ) {
    return null;
  }

  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(destination.latitude - origin.latitude);
  const longitudeDelta = radians(destination.longitude - origin.longitude);
  const originLatitude = radians(origin.latitude);
  const destinationLatitude = radians(destination.latitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(originLatitude) *
      Math.cos(destinationLatitude) *
      Math.sin(longitudeDelta / 2) ** 2;
  const clampedHaversine = Math.min(1, Math.max(0, haversine));

  return (
    6371.0088 *
    2 *
    Math.atan2(Math.sqrt(clampedHaversine), Math.sqrt(1 - clampedHaversine))
  );
}

export function isDeliveryLocationServiceable(options: {
  zipcode: string;
  restrictDeliveryToZipcodes: boolean;
  serviceableZipcodes: readonly DeliveryCoverageZipcode[];
  storeLocation?: DeliveryCoordinates | null;
  customerLocation?: DeliveryCoordinates | null;
  radiusKm?: number | null;
}): boolean {
  const matchedZipcode = options.serviceableZipcodes.some(
    (zipcode) => zipcode.isActive && zipcode.code === options.zipcode.trim()
  );
  const zipServiceable = !options.restrictDeliveryToZipcodes || matchedZipcode;
  const distanceKm = getDistanceKm(options.storeLocation, options.customerLocation);

  if (distanceKm === null) return zipServiceable;

  const radiusKm =
    typeof options.radiusKm === "number" && Number.isFinite(options.radiusKm)
      ? Math.max(0, options.radiusKm)
      : 20;
  return (
    distanceKm <= radiusKm ||
    (options.restrictDeliveryToZipcodes && matchedZipcode)
  );
}
