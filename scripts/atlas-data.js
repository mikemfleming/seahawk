const coordinateLink = /\[([^\]]+)\]\(https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=(-?[\d.]+),(-?[\d.]+)\)/g;
const normalize = value => value.normalize('NFD').replace(/\p{Mark}/gu, '').toLowerCase();
const slug = value => normalize(value).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const types = [
  ['Waypoints', /waypoint/i],
  ['Buoys & aids', /buoy|lighthouse|standpipe/i],
  ['Rigs & wells', /rig|platform|well|standpipe|yellowlegs|black 784|apache/i],
  ['Reefs & grounds', /reef|rock|grounds|bank|kitchen|corner/i],
  ['Ports & waterways', /harbor|marina|anchorage|channel|jetty|waterway/i],
];

function evidencePages(note) {
  const pages = new Set();
  for (const [, start, end] of note.matchAll(/\b(?:pp?\.|pages?)\s*(\d+)(?:[–-](\d+))?/gi)) {
    for (let page = Number(start); page <= Number(end || start); page++) pages.add(page);
  }
  return [...pages];
}

export function buildAtlas(markdown, entries) {
  const sources = new Map([...markdown.matchAll(/^\[([^\]]+)\]: <(https?:\/\/[^>]+)>/gm)]
    .map(([, label, url]) => [label, url]));
  const features = [];
  let region;
  for (const line of markdown.split(/\r?\n/)) {
    if (line.startsWith('## ')) region = line.includes('Texas') ? 'texas' : 'hawaii';
    if (!line.startsWith('| ') || line.startsWith('| Name in the log')) continue;
    const [, name, coordinate, label, evidence] = line.split('|').map(part => part.trim());
    const placeId = slug(name);
    const references = evidencePages(evidence);
    const exactName = name.replace(/\s*\([^)]*\)/g, '').split(' / ')[0];
    const escapedName = normalize(exactName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const mention = new RegExp('(?:^|[^a-z0-9])' + escapedName + '(?:$|[^a-z0-9])');
    const links = entries.filter(entry => mention.test(normalize(entry.text)) &&
      (!references.length || entry.pages.some(page => references.includes(page))))
      .map(({id, title, year}) => ({id, title, year}));
    const sourceLinks = [...evidence.matchAll(/\[([^\]]+)\]/g)]
      .flatMap(([, key]) => sources.has(key) ? [{label: key, url: sources.get(key)}] : []);
    const confidence = /area|route|landmark area|shoreline|basin|city center/i.test(label) ? 'area'
      : /^Recorded$|^Documented|^Strong match/.test(label) && !/lead candidate/i.test(evidence) ? 'documented'
      : /^Published/.test(label) && !/candidate/i.test(evidence) ? 'documented' : 'estimated';
    const [primary] = coordinate.matchAll(coordinateLink);
    function addPoint(match, role, index) {
      const coordinates = match ? [Number(match[3]), Number(match[2])] : null;
      if (coordinates && (Math.abs(coordinates[0]) > 180 || Math.abs(coordinates[1]) > 90)) {
        throw new Error('Invalid atlas coordinate for ' + name);
      }
      features.push({
        type: 'Feature', id: index ? placeId + '-alternative-' + index : placeId,
        geometry: coordinates ? {type: 'Point', coordinates} : null,
        properties: {
          placeId, name, region, type: types.find(([, pattern]) => pattern.test(name))?.[0] || 'Shore & landmarks',
          label, confidence, role, alternativeLabel: index ? match[1] : null, coordinateText: match?.[1] || null,
          evidence: evidence.replaceAll(coordinateLink, '$1').replace(/\s*\[([^\]]+)\]/g,
            (whole, key) => sources.has(key) ? '' : whole).replaceAll('**', ''),
          sources: sourceLinks, pages: references, links,
        },
      });
    }
    addPoint(primary, confidence === 'area' ? 'reference' : 'primary', 0);
    [...evidence.matchAll(coordinateLink)].forEach((match, index) => addPoint(match, 'alternative', index + 1));
  }
  const anchorage = features.find(feature => feature.id === 'farewell-anchorage');
  if (anchorage) {
    // 33 CFR 166.200(d)(5), both published anchorage areas in longitude/latitude order.
    const rings = [
      [[49,54,59,56], [45,22,51,19], [51,46,40,12], [53,36,56,30]],
      [[45,14,55,26], [43,0,55,27], [44,9,53,25]],
    ].map(ring => {
      const positions = ring.map(([latMin, latSec, lonMin, lonSec]) =>
        [-(96 + lonMin / 60 + lonSec / 3600), 27 + latMin / 60 + latSec / 3600]);
      return [[...positions, positions[0]].reverse()];
    });
    features.push({
      type: 'Feature', id: 'farewell-anchorage-published-area',
      geometry: {type: 'MultiPolygon', coordinates: rings},
      properties: {...anchorage.properties, role: 'area', coordinateText: null},
    });
  }
  return {type: 'FeatureCollection', features};
}
