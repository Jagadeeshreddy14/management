export interface DeliveryCoordinates {
  latitude: number;
  longitude: number;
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

export function getDeliveryRadiusKm(radiusKm?: number | null): number {
  return typeof radiusKm === "number" &&
    Number.isFinite(radiusKm) &&
    radiusKm >= 0
    ? radiusKm
    : 20;
}

export function isDeliveryLocationServiceable(options: {
  storeLocation?: DeliveryCoordinates | null;
  customerLocation?: DeliveryCoordinates | null;
  radiusKm?: number | null;
}): boolean {
  const distanceKm = getDistanceKm(options.storeLocation, options.customerLocation);
  return distanceKm !== null && distanceKm <= getDeliveryRadiusKm(options.radiusKm);
}
