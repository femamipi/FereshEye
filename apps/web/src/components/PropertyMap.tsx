import { useEffect, useRef, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import type { PropertySearchResource } from '@eagleeye/shared';
import 'maplibre-gl/dist/maplibre-gl.css';

export function PropertyMap({
  properties,
  selectedId,
  onSelect,
}: {
  properties: PropertySearchResource[];
  selectedId: string | null;
  onSelect(propertyId: string): void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const markers = useRef<Marker[]>([]);
  const library = useRef<typeof maplibregl | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!container.current || map.current) return;
    let disposed = false;
    void import('maplibre-gl').then(({ default: maplibregl }) => {
      if (disposed || !container.current) return;
      library.current = maplibregl;
      map.current = new maplibregl.Map({
        container: container.current,
        style: {
          version: 8,
          sources: {
            osm: {
              type: 'raster',
              tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
              tileSize: 256,
              attribution: '© OpenStreetMap contributors',
            },
          },
          layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
        },
        center: [-91.2, 31.1],
        zoom: 5,
        minZoom: 3,
        maxZoom: 18,
      });
      map.current.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
      setReady(true);
    });
    return () => {
      disposed = true;
      map.current?.remove();
      map.current = null;
      library.current = null;
    };
  }, []);

  useEffect(() => {
    for (const marker of markers.current) marker.remove();
    markers.current = [];
    const activeMap = map.current;
    const maplibregl = library.current;
    if (!activeMap || !maplibregl || !ready) return;
    const located = properties.filter((property) => property.location);
    for (const property of located) {
      const element = document.createElement('button');
      element.type = 'button';
      element.className = property.propertyId === selectedId ? 'map-marker selected' : 'map-marker';
      element.setAttribute('aria-label', `Select ${property.normalizedAddress}`);
      element.textContent = property.unifiedScore?.toFixed(0) ?? '•';
      element.addEventListener('click', () => onSelect(property.propertyId));
      const marker = new maplibregl.Marker({ element })
        .setLngLat([property.location!.lon, property.location!.lat])
        .addTo(activeMap);
      markers.current.push(marker);
    }
    if (located.length > 0) {
      const bounds = new maplibregl.LngLatBounds();
      for (const property of located)
        bounds.extend([property.location!.lon, property.location!.lat]);
      activeMap.fitBounds(bounds, { padding: 64, maxZoom: 13, duration: 0 });
    }
  }, [properties, selectedId, onSelect, ready]);

  return <div className="property-map" ref={container} aria-label="Property opportunity map" />;
}
