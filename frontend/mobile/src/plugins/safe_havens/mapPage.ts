// The Leaflet page shared by SafeHavenMap (react-native-webview) and SafeHavenMap.web (iframe srcDoc).
// Loaded once; every update arrives as a `state` message (never a reload). Zero API keys: Leaflet 1.9.4
// from unpkg (SRI-pinned) and OpenStreetMap standard tiles, rendered greyscale (inverted in dark mode) so
// the map stays calm and carries none of OSM's red/orange road colours. (CARTO basemaps now return an
// "API key required" watermark, so they are not used.) Attribution is drawn natively over the map (see
// SafeHavenModule), so the page itself renders no text and needs no fonts.
import { glyphSvg } from './glyphs';
import type { LatLng, SafeHavenDestination } from './types';

export type MapColors = { canvas: string; surface: string; route: string; hairline: string; glyph: string };

export type MapState = {
  type: 'state';
  dark: boolean;
  colors: MapColors;
  /** The real device location, or null while it hasn't arrived yet — no marker is drawn for it then. */
  user: [number, number] | null;
  /** Viewport center only; used to frame the map before a real fix arrives. Never rendered as a marker. */
  center: [number, number];
  places: { id: string; lat: number; lng: number; selected: boolean; glyph: string }[];
  route: [number, number][] | null;
  /** The map re-frames only when this changes (selection / origin), not on theme or style updates. */
  fitKey: string;
};

export type MapMessage = { type: 'ready' } | { type: 'offline' };

export function buildMapState(opts: {
  user: LatLng | null;
  center: LatLng;
  places: SafeHavenDestination[];
  selectedId: string | null;
  route: LatLng[] | null;
  dark: boolean;
  colors: MapColors;
}): MapState {
  const { user, center, places, selectedId, route, dark, colors } = opts;
  return {
    type: 'state',
    dark,
    colors,
    user: user ? [user.lat, user.lng] : null,
    center: [center.lat, center.lng],
    places: places.map((p) => ({
      id: p.id,
      lat: p.coordinates.lat,
      lng: p.coordinates.lng,
      selected: p.id === selectedId,
      glyph: glyphSvg(p.category, p.id === selectedId ? colors.route : colors.glyph),
    })),
    route: route && route.length > 1 ? route.map((p) => [p.lat, p.lng]) : null,
    fitKey: `${selectedId ?? '*'}|${route?.length ?? 0}|${center.lat.toFixed(4)},${center.lng.toFixed(4)}|${places.length}`,
  };
}

export const MAP_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"
  integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"
  integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
<style>
  html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }
  .leaflet-container { background: transparent; }
  .leaflet-tile-pane { filter: grayscale(1) contrast(1.25) brightness(0.95); } /* street-level OSM is pale tan on white */
  .ss-dark .leaflet-tile-pane { filter: grayscale(1) invert(1) brightness(0.9) contrast(0.85); }
  .ss-u { position: relative; width: 28px; height: 28px; }
  .ss-u i { position: absolute; left: 0; top: 0; width: 28px; height: 28px; border-radius: 50%; opacity: 0.18; }
  .ss-u b { position: absolute; left: 8px; top: 8px; width: 12px; height: 12px; border-radius: 50%;
            border: 2px solid; box-sizing: border-box; }
  .ss-p { width: 28px; height: 28px; border-radius: 50%; box-sizing: border-box; border-style: solid;
          display: flex; align-items: center; justify-content: center; }
  .ss-p svg { display: block; }
</style>
</head>
<body>
<div id="map"></div>
<script>
(function () {
  var map = null, userMarker = null, places = null, line = null;
  var lastFit = null, pending = null;

  function post(msg) {
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg));
    else if (window.parent && window.parent !== window) window.parent.postMessage({ source: 'ss-map', msg: msg }, '*');
  }

  function apply(s) {
    document.body.style.background = s.colors.canvas;
    document.body.className = s.dark ? 'ss-dark' : '';

    var uIcon = L.divIcon({
      className: '', iconSize: [28, 28], iconAnchor: [14, 14],
      html: '<div class="ss-u"><i style="background:' + s.colors.route + '"></i>' +
            '<b style="background:' + s.colors.route + ';border-color:' + s.colors.surface + '"></b></div>'
    });
    if (s.user) {
      if (!userMarker) userMarker = L.marker(s.user, { icon: uIcon, interactive: false, keyboard: false, zIndexOffset: 1000 }).addTo(map);
      else { userMarker.setLatLng(s.user); userMarker.setIcon(uIcon); }
    } else if (userMarker) {
      map.removeLayer(userMarker);
      userMarker = null;
    }

    places.clearLayers();
    for (var i = 0; i < s.places.length; i++) {
      var p = s.places[i];
      var html = '<div class="ss-p" style="background:' + s.colors.surface + ';border-color:' +
        (p.selected ? s.colors.route : s.colors.hairline) + ';border-width:' + (p.selected ? 2 : 1) + 'px">' + p.glyph + '</div>';
      L.marker([p.lat, p.lng], {
        icon: L.divIcon({ className: '', html: html, iconSize: [28, 28], iconAnchor: [14, 14] }),
        interactive: false, keyboard: false, zIndexOffset: p.selected ? 500 : 0
      }).addTo(places);
    }

    if (line) { map.removeLayer(line); line = null; }
    if (s.route) line = L.polyline(s.route, { color: s.colors.route, weight: 4, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(map);

    if (s.fitKey !== lastFit) {
      var first = lastFit === null;
      lastFit = s.fitKey;
      var pts = s.route ? s.route.slice() : [s.center];
      if (!s.route) for (var j = 0; j < s.places.length; j++) pts.push([s.places[j].lat, s.places[j].lng]);
      map.fitBounds(L.latLngBounds(pts), { padding: [28, 28], maxZoom: 17, animate: !first });
    }
  }

  window.ssUpdate = function (s) {
    pending = s;
    if (map) apply(s);
  };

  window.addEventListener('message', function (e) {
    var d = e.data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (_) { return; } }
    if (d && d.type === 'state') window.ssUpdate(d);
  });

  if (!window.L) { post({ type: 'offline' }); return; }
  map = L.map('map', {
    zoomControl: false, attributionControl: false, dragging: false, touchZoom: false,
    scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, tap: false,
    zoomSnap: 0.25, inertia: false
  });
  L.tileLayer('https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png', {
    maxZoom: 20,
    subdomains: ['a', 'b', 'c']
  }).addTo(map);
  places = L.layerGroup().addTo(map);
  window.addEventListener('resize', function () {
    if (map) map.invalidateSize();
  });
  if (pending) apply(pending);
  else map.setView([40.7527, -73.9772], 15);
  post({ type: 'ready' });
})();
</script>
</body>
</html>`;
