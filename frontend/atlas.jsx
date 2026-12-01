import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

const regions = {
  texas: { name: 'Port Aransas', subtitle: 'TEXAS · GULF COAST', center: [-96.78, 27.76], zoom: 9 },
  hawaii: { name: 'Kona', subtitle: 'HAWAIʻI · BIG ISLAND', center: [-155.96, 19.48], zoom: 8.7 },
};

const imagery = {
  tile: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}',
  credit: 'U.S. Geological Survey · The National Map',
  zoom: 16,
};
const wms = 'SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/png&STYLES=';
const views = {
  Hybrid: imagery,
  Satellite: imagery,
  Bathymetry: {
    tile: 'https://gis.ngdc.noaa.gov/arcgis/rest/services/DEM_mosaics/DEM_global_mosaic_hillshade/ImageServer/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=png24&f=image',
    credit: '<a href="https://www.ncei.noaa.gov/products/coastal-elevation-models">NOAA NCEI · DEM Global Mosaic</a>',
    zoom: 16,
  },
  Nautical: {
    tile: 'https://gis.charttools.noaa.gov/arcgis/rest/services/MCS/NOAAChartDisplay/MapServer/exts/MaritimeChartService/WMSServer?' + wms + '&LAYERS=1,2,3,4,5,6,7',
    credit: 'NOAA Office of Coast Survey · Chart Display Service',
    zoom: 16,
  },
};

const shades = { documented: '#94ebe1', estimated: '#ffd08d', area: '#c7d4df' };
const describe = { documented: 'Recorded or published', estimated: 'Estimated or disputed', area: 'Area reference' };

function setBasemap(map, view) {
  if (map.getLayer('basemap')) map.removeLayer('basemap');
  if (map.getSource('basemap')) map.removeSource('basemap');
  const { tile, credit, zoom } = views[view];
  map.addSource('basemap', { type: 'raster', tiles: [tile], tileSize: 256, maxzoom: zoom, attribution: credit });
  map.addLayer({ id: 'basemap', type: 'raster', source: 'basemap', paint: {
    'raster-brightness-max': view === 'Nautical' ? 0.95 : 0.82,
    'raster-saturation': view === 'Nautical' ? -0.15 : -0.22,
  } }, map.getLayer('search-areas') ? 'search-areas' : undefined);
}

function AtlasMap({ region, view, features, selected, onSelect }) {
  const container = useRef(null);
  const mapReference = useRef(null);
  const [ready, setReady] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [tileError, setTileError] = useState(false);

  useEffect(() => {
    let map;
    try {
      map = new maplibregl.Map({
        container: container.current, ...regions.texas, maxZoom: 17, minZoom: 4, renderWorldCopies: false,
        style: { version: 8, sources: {}, layers: [{ id: 'water', type: 'background', paint: { 'background-color': '#12343d' } }] },
        attributionControl: { compact: true },
      });
    } catch {
      setUnavailable(true);
      return;
    }
    mapReference.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'nautical' }), 'bottom-left');
    map.on('load', () => setReady(true));
    map.on('error', event => {
      if (event.sourceId === 'basemap' || event.tile) setTileError(true);
    });
    return () => { map.remove(); mapReference.current = null; };
  }, []);

  useEffect(() => {
    if (!ready) return;
    setTileError(false);
    setBasemap(mapReference.current, view);
  }, [ready, view]);

  useEffect(() => {
    if (ready) mapReference.current.jumpTo(regions[region]);
  }, [ready, region]);

  useEffect(() => {
    if (!ready) return;
    const map = mapReference.current;
    const data = {type: 'FeatureCollection', features: features.filter(feature => feature.properties.role === 'area')};
    const source = map.getSource('regions');
    if (source) {
      source.setData(data);
      return;
    }
    map.addSource('regions', {type: 'geojson', data});
    map.addLayer({id: 'search-areas', type: 'fill', source: 'regions',
      paint: {'fill-color': '#ffd08d', 'fill-opacity': 0.22}});
    map.addLayer({id: 'search-outlines', type: 'line', source: 'regions',
      paint: {'line-color': '#ffd08d', 'line-width': 1.4, 'line-dasharray': [3, 2]}});
  }, [ready, features]);

  useEffect(() => {
    if (!ready) return;
    const map = mapReference.current;
    const renderable = features.filter(feature => feature.geometry?.type === 'Point');
    const markers = renderable.map(feature => {
      const { name, confidence, role } = feature.properties;
      const active = selected === feature.id;
      const element = document.createElement('button');
      element.type = 'button';
      element.className = 'pin ' + (role === 'alternative' ? 'estimated' : confidence) + (active ? ' active' : '');
      element.setAttribute('aria-label', name + (role === 'alternative' ? ', alternate position' : ''));
      element.setAttribute('aria-pressed', String(active));
      element.title = element.getAttribute('aria-label');
      if (active || ((view === 'Hybrid' || view === 'Bathymetry') && ['yellowlegs-672-a', 'port-aransas', 'hospital-reef-hospital-rock', 'honokohau-harbor', 'uu-buoy', 'kawaihae-harbor'].includes(feature.id))) {
        const label = document.createElement('span');
        label.className = 'pin-label';
        label.textContent = name;
        element.append(label);
      }
      element.onclick = () => onSelect(feature.id);
      return new maplibregl.Marker({ element }).setLngLat(feature.geometry.coordinates).addTo(map);
    });
    return () => markers.forEach(marker => marker.remove());
  }, [ready, features, selected, view, onSelect]);

  useEffect(() => {
    if (!ready || !selected) return;
    const feature = features.find(place => place.id === selected);
    if (!feature?.geometry) return;
    const map = mapReference.current;
    const coordinates = feature.geometry.coordinates;
    if (!map.getBounds().contains(coordinates)) map.jumpTo({ center: coordinates });
  }, [ready, selected, features]);

  return <>
    <div ref={container} className="map" aria-label="Interactive map of Seahawk locations" />
    {unavailable && <p className="map-message">The map needs WebGL. You can still browse places and read their evidence.</p>}
    {tileError && <p className="map-message">Some basemap tiles are unavailable. Seahawk locations are still visible.</p>}
  </>;
}

function Details({ feature, alternatives, onSelect, onClose }) {
  const place = feature.properties;
  return <section className="details" aria-label="Location details">
    <button className="close" onClick={onClose} aria-label="Close location details">×</button>
    <p className="eyebrow">{place.type}</p>
    <h2>{place.name}</h2>
    <p className="status"><span className={'dot ' + place.confidence} />{place.role === 'alternative' ? 'Alternative position' : place.label}
      {place.coordinateText && <span className="coords">{place.coordinateText}</span>}
    </p>
    <p>{place.evidence}</p>
    {place.placeId === 'farewell-anchorage' && <p>The shaded outlines show the published anchorage areas. The logbook identification is probable.</p>}
    {alternatives.length > 1 && <div className="detail-links">
      {alternatives.filter(item => item.id !== feature.id).map(item =>
        <button key={item.id} onClick={() => onSelect(item.id)}>
          {item.properties.alternativeLabel || 'Register position'} · {item.properties.coordinateText}
        </button>)}
    </div>}
    <div className="detail-links">
      {place.links.map(link => <a key={link.id} href={'../#context-' + link.id}>{link.title} ↗</a>)}
      {place.pages.map(page => <a key={page} href={'../#page-' + String(page).padStart(3, '0')}>Page {page} ↗</a>)}
      {place.sources.map(source => <a key={source.label} href={source.url}>{source.label} ↗</a>)}
    </div>
  </section>;
}

function Atlas() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [region, setRegion] = useState('texas');
  const [view, setView] = useState('Nautical');
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [year, setYear] = useState('');
  const [selected, setSelected] = useState(null);
  useEffect(() => {
    fetch('./locations.geojson').then(response => {
      if (!response.ok) throw new Error('Atlas data unavailable');
      return response.json();
    }).then(collection => {
      setData(collection);
      const place = collection.features.find(feature => feature.geometry?.type === 'Point' && '#' + feature.id === location.hash);
      if (place) { setRegion(place.properties.region); setSelected(place.id); }
    }).catch(() => setError(true));
  }, []);

  const regional = useMemo(() => (data?.features || []).filter(feature => feature.properties.region === region), [data, region]);
  const isPlace = feature => !['alternative', 'area'].includes(feature.properties.role);
  const places = regional.filter(isPlace);
  const availableTypes = [...new Set(places.map(feature => feature.properties.type))].sort();
  const availableYears = [...new Set(places.flatMap(feature => feature.properties.links.map(link => link.year)).filter(Boolean))].sort();
  const visible = useMemo(() => regional.filter(({ id, properties: place }) => {
    if (place.role === 'alternative' && id !== selected) return false;
    const matchesYear = year === 'unlinked' ? !place.links.some(link => link.year) : place.links.some(link => link.year === year);
    return (!type || place.type === type) && (!year || matchesYear) &&
      (place.name + ' ' + place.evidence).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  }), [regional, query, type, year, selected]);
  const matching = visible.filter(isPlace);
  const active = visible.find(feature => feature.id === selected);
  function switchRegion(nextRegion) {
    setRegion(nextRegion);
    setSelected(null);
    setQuery('');
    setType('');
    setYear('');
  }

  return <div className="shell">
    <nav className="atlas-nav" aria-label="Seahawk navigation">
      <a href="../">← Back to the logbook</a>
    </nav>
    <main>
      <div className="intro">
        <div><p className="eyebrow">CAPTAIN EDDIE’S FISH TALES</p><h1>Seahawk Atlas</h1>
          <p className="deck">Fishing grounds, harbors and handwritten waypoints from the Texas coast to Hawaiʻi.</p></div>
        <div className="regions" aria-label="Region">{Object.entries(regions).map(([id, item]) =>
          <button key={id} aria-pressed={region === id} onClick={() => switchRegion(id)}>
            <span>{item.subtitle}</span>{item.name}
          </button>)}</div>
      </div>
      <div className="layout">
        <aside className="register">
          <div className="register-header">
            <h2>Location register</h2>
            <p aria-live="polite">{error ? 'The register could not load.' : data ? matching.length + ' places shown' : 'Loading places…'}</p>
            <label className="search"><span aria-hidden="true">⌕</span>
              <input type="search" placeholder="Find a place…" aria-label="Find a place" value={query} onChange={event => setQuery(event.target.value)} />
            </label>
            <div className="filters">
              <select aria-label="Location type" value={type} onChange={event => setType(event.target.value)}>
                <option value="">All types</option>{availableTypes.map(item => <option key={item}>{item}</option>)}
              </select>
              <select aria-label="Logbook year" value={year} onChange={event => setYear(event.target.value)}>
                <option value="">All years</option>{availableYears.map(item => <option key={item}>{item}</option>)}
                <option value="unlinked">No dated link</option>
              </select>
            </div>
          </div>
          <ul className="places">{matching.map(({ id, properties: place }) =>
            <li key={id}><button aria-pressed={active?.properties.placeId === id} onClick={() => setSelected(id)}>
              <span className={'dot ' + place.confidence} aria-hidden="true" />
              <span>{place.name}<small>{place.label}</small></span><span className="chevron" aria-hidden="true">›</span>
            </button></li>)}</ul>
          {data && !matching.length && <p className="empty">No places match these filters.</p>}
        </aside>
        <section className="chart" aria-label="Atlas chart">
          <div className="chart-toolbar">
            <div className="view-buttons" aria-label="Map view">{Object.keys(views).map(item =>
              <button key={item} aria-pressed={view === item} onClick={() => setView(item)}>{item}</button>)}</div>
            <span className="chart-note">HISTORICAL REFERENCE</span>
          </div>
          <div className="map-frame">
            <AtlasMap region={region} view={view} features={visible} selected={selected} onSelect={setSelected} />
            {active && <Details feature={active} alternatives={regional.filter(feature => feature.geometry?.type === 'Point' && feature.properties.placeId === active.properties.placeId)} onSelect={setSelected} onClose={() => setSelected(null)} />}
          </div>
          <div className="legend" aria-label="Location legend">{Object.keys(shades).map(key =>
            <span key={key}><i className={'dot ' + key} />{describe[key]}</span>)}
            <span className="legend-note">For reference only</span>
          </div>
        </section>
      </div>
    </main>
  </div>;
}

createRoot(document.getElementById('atlas')).render(<Atlas />);
