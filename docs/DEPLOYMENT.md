# Production deployment configuration

Set these variables in the production service and redeploy:

- `APP_BASE_URL`: the public HTTPS origin of the app (for example,
  `https://your-domain.example`). This is used to build PhonePe payment return
  URLs and password-reset links, and must not be a container or `localhost` URL.
- `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`: a browser key for Google Maps. Enable
  Maps JavaScript API and Places API (New), enable billing, and restrict the
  key to those APIs and the deployed site's HTTP referrer. Because this is a
  `NEXT_PUBLIC_` variable, set it in the build environment and redeploy after
  changing it.
