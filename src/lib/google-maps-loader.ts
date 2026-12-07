type GoogleMapsLoader = typeof import("@googlemaps/js-api-loader");
type GoogleMapsLibraries = {
  Map: typeof google.maps.Map;
  Marker: typeof google.maps.Marker;
  Polyline: typeof google.maps.Polyline;
};

let googleMapsLoaderPromise: Promise<GoogleMapsLoader> | null = null;
let googleMapsLibrariesPromise: Promise<GoogleMapsLibraries> | null = null;
let googleMapsPlacesLibraryPromise: Promise<google.maps.PlacesLibrary> | null = null;

function loadGoogleMapsLoader(apiKey: string) {
  if (!googleMapsLoaderPromise) {
    googleMapsLoaderPromise = import("@googlemaps/js-api-loader").then((loader) => {
      loader.setOptions({ key: apiKey, v: "weekly" });
      return loader;
    });
  }
  return googleMapsLoaderPromise;
}

export function loadGoogleMapsLibraries(apiKey: string) {
  if (!googleMapsLibrariesPromise) {
    googleMapsLibrariesPromise = (async () => {
      const { importLibrary } = await loadGoogleMapsLoader(apiKey);
      const [mapsLibrary, markerLibrary] = await Promise.all([
        importLibrary("maps"),
        importLibrary("marker"),
      ]);
      return {
        Map: mapsLibrary.Map,
        Marker: markerLibrary.Marker,
        Polyline: mapsLibrary.Polyline,
      };
    })();
  }
  return googleMapsLibrariesPromise;
}

export function loadGoogleMapsPlacesLibrary(apiKey: string) {
  if (!googleMapsPlacesLibraryPromise) {
    googleMapsPlacesLibraryPromise = loadGoogleMapsLoader(apiKey).then(({ importLibrary }) =>
      importLibrary("places")
    );
  }
  return googleMapsPlacesLibraryPromise;
}
