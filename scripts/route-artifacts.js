import {readFileSync} from 'node:fs';
import {buildAtlas} from './atlas-data.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const routes = JSON.parse(read('../content/entry-routes.json'));
const places = new Map(buildAtlas(read('../Seahawk-location-register.md'), []).features
  .filter(feature => feature.geometry?.type === 'Point').map(feature => [feature.id, feature]));
const charts = {
  texas: {width: 1700, height: 1410, extent: [-10836952.428725181, 3153488.709331519, -10682218.33652253, 3281793.563962988]},
  hawaii: {width: 1700, height: 3224, extent: [-17410368.36006799, 2144342.733619994, -17326878.74197303, 2302670.4948368026]},
};
const attribution = 'https://nauticalcharts.noaa.gov/data/gis-data-and-services.html';
const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function project([longitude, latitude], chart) {
  const [west, south, east, north] = chart.extent;
  const radians = Math.PI / 180;
  const x = longitude * radians * 6378137;
  const y = Math.log(Math.tan(Math.PI / 4 + latitude * radians / 2)) * 6378137;
  return [(x - west) / (east - west) * chart.width, (north - y) / (north - south) * chart.height];
}

function routePath(points) {
  const pointText = ([x, y]) => x.toFixed(2) + ',' + y.toFixed(2);
  const distance = ([x, y], [nextX, nextY]) => Math.hypot(nextX - x, nextY - y);
  const stops = points.filter((point, index) => !index || distance(points[index - 1], point) > 0.01);
  if (stops.length < 2) return '';

  // Ease into turns without moving any of the mapped stops.
  let path = 'M' + pointText(stops[0]);
  for (let index = 0; index < stops.length - 1; index++) {
    const a = stops[index];
    const b = stops[index + 1];
    const length = distance(a, b);
    const dx = (b[0] - a[0]) / length;
    const dy = (b[1] - a[1]) / length;
    if (stops.length === 2) {
      const bend = Math.min(length * 0.12, 18);
      const middle = [(a[0] + b[0]) / 2 - dy * bend, (a[1] + b[1]) / 2 + dx * bend];
      path += ' Q' + pointText(middle) + ' ' + pointText(b);
      continue;
    }
    const previous = stops[index - 1];
    const next = stops[index + 2];
    const tangent = (from, to) => {
      const run = distance(from, to);
      if (!run) return [dx, dy];
      const x = (to[0] - from[0]) / run;
      const y = (to[1] - from[1]) / run;
      return x * dx + y * dy < 0.35 ? [dx, dy] : [x, y];
    };
    const [startX, startY] = previous ? tangent(previous, b) : [dx, dy];
    const [endX, endY] = next ? tangent(a, next) : [dx, dy];
    const start = Math.min(length / 4, previous ? distance(previous, a) / 3 : 24, 24);
    const end = Math.min(length / 4, next ? distance(b, next) / 3 : 24, 24);
    path += ' C' + pointText([a[0] + startX * start, a[1] + startY * start])
      + ' ' + pointText([b[0] - endX * end, b[1] - endY * end]) + ' ' + pointText(b);
  }
  return path;
}

export function renderRouteArtifact(entryId) {
  if (!Object.hasOwn(routes, entryId)) return '';
  const legs = routes[entryId].map(leg => leg.map(id => {
    const feature = places.get(id);
    if (!feature) throw new Error('Unresolved route location ' + id + ' in ' + entryId);
    return feature;
  }));
  const features = [...new Set(legs.flat())];
  const region = features[0].properties.region;
  const chart = charts[region];
  if (features.some(feature => feature.properties.region !== region)) {
    throw new Error('Route spans multiple chart regions: ' + entryId);
  }

  const points = features.map(feature => project(feature.geometry.coordinates, chart));
  const xs = points.map(point => point[0]);
  const ys = points.map(point => point[1]);
  const width = 640, height = 400;
  const frameWidth = Math.max((Math.max(...xs) - Math.min(...xs)) * 1.27,
    (Math.max(...ys) - Math.min(...ys)) * 1.27 * width / height, 410);
  const frameHeight = frameWidth * height / width;
  const left = Math.min(Math.max((Math.max(...xs) + Math.min(...xs) - frameWidth) / 2, 0), chart.width - frameWidth);
  const top = Math.min(Math.max((Math.max(...ys) + Math.min(...ys) - frameHeight) / 2, 0), chart.height - frameHeight);
  const scale = width / frameWidth;
  const markers = new Map(features.map((feature, index) => {
    const [x, y] = points[index];
    return [feature, {number: index + 1, x: ((x - left) * scale).toFixed(2), y: ((y - top) * scale).toFixed(2)}];
  }));
  const paths = legs.map(leg => routePath(leg.map(feature => {
    const {x, y} = markers.get(feature);
    return [Number(x), Number(y)];
  }))).filter(Boolean);
  const lines = paths.map(path =>
    `<path class="route-outline" d="${path}"/><path class="route-line" d="${path}"/>`).join('');
  const pins = [...markers].map(([feature, {number, x, y}]) =>
    `<g class="route-pin"><title>${escape(feature.properties.name)}</title><circle cx="${x}" cy="${y}" r="11"/><text x="${x}" y="${y}" dy=".34em">${number}</text></g>`).join('');
  const title = lines ? 'Reconstructed route' : 'Location references';
  const caption = lines
    ? 'Red lines sketch the order of the mapped stops. The bends are illustrative, and gaps mark legs the log does not locate.'
    : 'The log identifies this area or references, but gives too little information to draw a route.';
  const stops = [...markers].map(([feature]) => {
    const {name, label, role} = feature.properties;
    return `<li>${escape(name)} <span>· ${escape(role === 'alternative' ? 'Alternative position' : label)}</span></li>`;
  }).join('');
  const order = legs.filter(leg => leg.length > 1).map(leg =>
    leg.map(feature => markers.get(feature).number).join(' → ')).join(' · ');

  return `<div class="page-artifacts entry-artifacts"><figure class="page-artifact route-artifact" id="artifact-A-route-${escape(entryId)}" data-artifact-type="route">
    <div class="artifact-image"><svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${title} on a NOAA nautical chart">
      <image href="art/routes/${region}.png" x="${-left * scale}" y="${-top * scale}" width="${chart.width * scale}" height="${chart.height * scale}" preserveAspectRatio="none"/>${lines}${pins}
    </svg></div>
    <figcaption><span class="artifact-type">Route chart</span><h3>${title}</h3><p class="artifact-caption">${caption}</p>
      ${order ? `<p class="route-order">Mapped order · ${order}</p>` : ''}
      <ol class="route-stops">${stops}</ol>
      <p class="context-note">Current <a href="${attribution}">NOAA Chart Display Service</a> · Historical reference only</p>
    </figcaption>
  </figure></div>`;
}
