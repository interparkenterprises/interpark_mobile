import { KENYA_CENTER, scriptSafe } from './location';

/*
|--------------------------------------------------------------------------
| Leaflet HTML for the WebView maps
|--------------------------------------------------------------------------
| Shared by the viewer (MapPlace) and the picker (LocationPickerModal).
| Every interpolated value is a validated number or goes through scriptSafe,
| so listing text can never inject markup into the page.
|
| Leaflet assets are pinned to 1.9.4 with Subresource Integrity, so a
| tampered CDN response is refused instead of executed.
*/

const LEAFLET_JS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
const LEAFLET_CSS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
const LEAFLET_JS_SRI = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';
const LEAFLET_CSS_SRI = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';

const PIN_COLOR = '#B42318';

const head = (extraCss = '') => `
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <link rel="stylesheet" href="${LEAFLET_CSS}" integrity="${LEAFLET_CSS_SRI}" crossorigin="" />
  <script src="${LEAFLET_JS}" integrity="${LEAFLET_JS_SRI}" crossorigin=""></script>
  <style>
    html, body { margin: 0; padding: 0; height: 100%; }
    #map { height: 100vh; width: 100vw; }
    .leaflet-control-attribution { font-size: 9px; }
    ${extraCss}
  </style>`;

const baseLayers = `
  const street = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(map);

  const satellite = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    { maxZoom: 19, attribution: 'Tiles &copy; Esri' }
  );

  L.control.layers({ Map: street, Satellite: satellite }, null, { position: 'topright' }).addTo(map);`;

const pinIcon = (size, border) => `
  const pinIcon = L.divIcon({
    className: '',
    html: '<div style="width:${size}px;height:${size}px;border-radius:50%;background:${PIN_COLOR};border:${border}px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.45);"></div>',
    iconSize: [${size}, ${size}],
    iconAnchor: [${size / 2}, ${size / 2}],
  });`;

/** Read-only map with one labelled pin. Posts { type: 'ready' | 'unavailable' }. */
export const buildViewerHtml = ({ latitude, longitude, label, zoom = 15 }) => `
<!doctype html>
<html>
  <head>${head(`
    .leaflet-popup-content-wrapper { border-radius: 10px; }
    .leaflet-popup-content { margin: 10px 12px; font-family: -apple-system, Roboto, sans-serif; font-size: 13.5px; color: #10201F; font-weight: 600; }
    .leaflet-control-layers { border-radius: 10px; }`)}
  </head>
  <body>
    <div id="map"></div>
    <script>
      const post = (o) => window.ReactNativeWebView.postMessage(JSON.stringify(o));

      if (typeof L === 'undefined') {
        post({ type: 'unavailable' });
      } else {
        const map = L.map('map', { zoomControl: true }).setView([${latitude}, ${longitude}], ${zoom});
        ${baseLayers}
        ${pinIcon(18, 3)}

        const popup = document.createElement('div');
        popup.textContent = ${scriptSafe(label || 'Selected location')};

        L.marker([${latitude}, ${longitude}], { icon: pinIcon }).addTo(map)
          .bindPopup(popup)
          .openPopup();

        post({ type: 'ready' });
      }
    </script>
  </body>
</html>`;

/**
 * Interactive map with a draggable pin.
 * Posts { type: 'ready' | 'unavailable' | 'pick', lat, lng }.
 * Exposes window.setPin(lat, lng, zoom) and window.flyTo(lat, lng, zoom).
 */
export const buildPickerHtml = ({
  lat = KENYA_CENTER.lat,
  lng = KENYA_CENTER.lng,
  zoom = KENYA_CENTER.zoom,
  hasPin = false,
} = {}) => `
<!doctype html>
<html>
  <head>${head('.leaflet-control-layers { border-radius: 10px; }')}
  </head>
  <body>
    <div id="map"></div>
    <script>
      const post = (o) => window.ReactNativeWebView.postMessage(JSON.stringify(o));

      if (typeof L === 'undefined') {
        post({ type: 'unavailable' });
      } else {
        const map = L.map('map', { zoomControl: true }).setView([${lat}, ${lng}], ${zoom});
        ${baseLayers}
        ${pinIcon(24, 4)}

        let marker = null;

        const place = (a, b) => {
          if (marker) {
            marker.setLatLng([a, b]);
            return;
          }
          marker = L.marker([a, b], { icon: pinIcon, draggable: true }).addTo(map);
          marker.on('dragend', () => {
            const p = marker.getLatLng();
            post({ type: 'pick', lat: p.lat, lng: p.lng });
          });
        };

        map.on('click', (e) => {
          place(e.latlng.lat, e.latlng.lng);
          post({ type: 'pick', lat: e.latlng.lat, lng: e.latlng.lng });
        });

        window.setPin = (a, b, z) => {
          place(a, b);
          map.setView([a, b], z || 17);
          post({ type: 'pick', lat: a, lng: b });
        };

        window.flyTo = (a, b, z) => {
          map.setView([a, b], z || 12);
        };

        ${hasPin ? `place(${lat}, ${lng});` : ''}
        post({ type: 'ready' });
      }
    </script>
  </body>
</html>`;