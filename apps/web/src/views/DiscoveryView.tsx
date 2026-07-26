import {
  Bath,
  BedDouble,
  Building,
  Columns3,
  List,
  Map,
  MapPin,
  Ruler,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { PropertyResource, PropertySearchResource } from '@eagleeye/shared';
import type { InvestorApi } from '../api.js';
import { PropertyMap } from '../components/PropertyMap.js';
import { EmptyState, ErrorState, LoadingState } from '../components/States.js';
import { useApiResource } from '../use-api-resource.js';
import { label } from './DashboardView.js';

type DisplayMode = 'split' | 'list' | 'map';

export function DiscoveryView({ api }: { api: InvestorApi }) {
  const [query, setQuery] = useState('');
  const [stateCode, setStateCode] = useState<'LA' | 'CA'>('LA');
  const [minimumScore, setMinimumScore] = useState('70');
  const [submitted, setSubmitted] = useState({ query: '', stateCode: 'LA', minimumScore: '70' });
  const [mode, setMode] = useState<DisplayMode>('split');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const search = useApiResource(
    (signal) => {
      const params = new URLSearchParams({
        stateCode: submitted.stateCode,
        minScore: submitted.minimumScore,
        limit: '50',
      });
      if (submitted.query) params.set('query', submitted.query);
      return api.searchProperties(params, signal);
    },
    [api, submitted],
  );

  const properties = useMemo(
    () => search.data?.data.map((result) => result.property) ?? [],
    [search.data],
  );
  useEffect(() => {
    if (selectedId && !properties.some((property) => property.propertyId === selectedId)) {
      setSelectedId(null);
    }
  }, [properties, selectedId]);
  const onSelect = useCallback((propertyId: string) => setSelectedId(propertyId), []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted({ query: query.trim(), stateCode, minimumScore });
  };

  return (
    <div className="view-stack discovery-view">
      <form className="filter-bar" onSubmit={submit}>
        <label className="search-field">
          <Search size={17} />
          <span className="sr-only">Search by address, city, or ZIP code</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Address, city, or ZIP"
          />
        </label>
        <label className="compact-field">
          <span>Market</span>
          <select
            value={stateCode}
            onChange={(event) => setStateCode(event.target.value as 'LA' | 'CA')}
          >
            <option value="LA">Louisiana</option>
            <option value="CA">California</option>
          </select>
        </label>
        <label className="compact-field score-filter">
          <span>Min. score</span>
          <input
            type="number"
            min="0"
            max="100"
            value={minimumScore}
            onChange={(event) => setMinimumScore(event.target.value)}
          />
        </label>
        <button className="primary-button" type="submit">
          <SlidersHorizontal size={16} />
          Apply
        </button>
        <div className="segmented-control" aria-label="Display mode">
          <ModeButton
            mode="split"
            current={mode}
            set={setMode}
            icon={Columns3}
            label="Split view"
          />
          <ModeButton mode="list" current={mode} set={setMode} icon={List} label="List view" />
          <ModeButton mode="map" current={mode} set={setMode} icon={Map} label="Map view" />
        </div>
      </form>

      <div className="result-toolbar">
        <div>
          <strong>{search.data?.meta.total ?? 0}</strong>
          <span> opportunities</span>
        </div>
        <span>
          {submitted.stateCode === 'LA' ? 'Louisiana' : 'California'} · Score{' '}
          {submitted.minimumScore}+
        </span>
      </div>

      {search.loading && !search.data && <LoadingState label="Finding opportunities" />}
      {search.error && !search.data && <ErrorState message={search.error} retry={search.reload} />}
      {!search.loading && properties.length === 0 && (
        <EmptyState
          title="No properties match this buy box"
          detail="Adjust the market, score threshold, or search terms."
        />
      )}
      {properties.length > 0 && (
        <section className={`discovery-grid mode-${mode}`}>
          {mode !== 'map' && (
            <div className="result-list" aria-label="Property search results">
              {properties.map((property) => (
                <PropertyRow
                  key={property.propertyId}
                  property={property}
                  selected={selectedId === property.propertyId}
                  onSelect={() => setSelectedId(property.propertyId)}
                />
              ))}
            </div>
          )}
          {mode !== 'list' && (
            <PropertyMap properties={properties} selectedId={selectedId} onSelect={onSelect} />
          )}
        </section>
      )}
      {selectedId && (
        <PropertyDrawer api={api} propertyId={selectedId} onClose={() => setSelectedId(null)} />
      )}
    </div>
  );
}

function ModeButton({
  mode,
  current,
  set,
  icon: Icon,
  label: buttonLabel,
}: {
  mode: DisplayMode;
  current: DisplayMode;
  set(mode: DisplayMode): void;
  icon: LucideIcon;
  label: string;
}) {
  return (
    <button
      className={current === mode ? 'selected' : ''}
      type="button"
      onClick={() => set(mode)}
      aria-label={buttonLabel}
      title={buttonLabel}
    >
      <Icon size={16} />
    </button>
  );
}

function PropertyRow({
  property,
  selected,
  onSelect,
}: {
  property: PropertySearchResource;
  selected: boolean;
  onSelect(): void;
}) {
  return (
    <button
      className={`property-row ${selected ? 'selected' : ''}`}
      type="button"
      onClick={onSelect}
    >
      <span className="property-thumb">
        <Building size={22} />
      </span>
      <span className="property-copy">
        <strong>{property.normalizedAddress}</strong>
        <span>
          {property.countyName} · {label(property.propertyType)}
        </span>
        <span className="property-facts">
          {property.bedrooms !== undefined && (
            <span>
              <BedDouble size={14} />
              {property.bedrooms}
            </span>
          )}
          {property.bathrooms !== undefined && (
            <span>
              <Bath size={14} />
              {property.bathrooms}
            </span>
          )}
          {property.buildingSqft !== undefined && (
            <span>
              <Ruler size={14} />
              {Number(property.buildingSqft).toLocaleString()} ft²
            </span>
          )}
        </span>
      </span>
      <span className="property-values">
        <strong>{property.unifiedScore?.toFixed(1) ?? '—'}</strong>
        <span>score</span>
        <small>{money(property.arv)} ARV</small>
      </span>
    </button>
  );
}

function PropertyDrawer({
  api,
  propertyId,
  onClose,
}: {
  api: InvestorApi;
  propertyId: string;
  onClose(): void;
}) {
  const resource = useApiResource<{ data: PropertyResource }>(
    (signal) => api.getProperty(propertyId, signal),
    [api, propertyId],
  );
  return (
    <aside className="property-drawer" aria-label="Property intelligence">
      <div className="drawer-heading">
        <div>
          <span className="section-kicker">Property intelligence</span>
          <h2>{resource.data?.data.normalizedAddress ?? 'Loading property'}</h2>
        </div>
        <button className="icon-button" type="button" onClick={onClose} aria-label="Close property">
          <X size={18} />
        </button>
      </div>
      {resource.loading && <LoadingState label="Loading property intelligence" />}
      {resource.error && <ErrorState message={resource.error} retry={resource.reload} />}
      {resource.data && <PropertyFacts property={resource.data.data} />}
    </aside>
  );
}

function PropertyFacts({ property }: { property: PropertyResource }) {
  const facts = [
    ['Property type', label(property.propertyType)],
    ['Beds / baths', `${property.bedrooms ?? '—'} / ${property.bathrooms ?? '—'}`],
    [
      'Living area',
      property.livingSqft ? `${Number(property.livingSqft).toLocaleString()} ft²` : '—',
    ],
    ['Year built', property.yearBuilt?.toString() ?? '—'],
    ['Occupancy', label(property.currentOccupancyStatus ?? 'unknown')],
    ['Lifecycle', label(property.currentLifecycleStage)],
    ['Data confidence', `${Math.round(Number(property.dataConfidenceScore) * 100)}%`],
    ['Last observed', new Date(property.lastSeenAt).toLocaleDateString()],
  ];
  return (
    <>
      <div className="property-location">
        <MapPin size={18} />
        <span>
          {property.city}, {property.stateCode} {property.postalCode}
        </span>
      </div>
      <dl className="fact-grid">
        {facts.map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function money(value: number | undefined): string {
  if (value === undefined) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);
}
