import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { InvestorApi } from '../api.js';
import { fakeApi } from '../test/fakes.js';
import { DiscoveryView } from './DiscoveryView.js';

vi.mock('maplibre-gl', () => {
  class Map {
    public addControl() {}
    public fitBounds() {}
    public remove() {}
  }
  class Marker {
    public setLngLat() {
      return this;
    }
    public addTo() {
      return this;
    }
    public remove() {}
  }
  class LngLatBounds {
    public extend() {
      return this;
    }
  }
  class NavigationControl {}
  return { default: { Map, Marker, LngLatBounds, NavigationControl } };
});

describe('property discovery', () => {
  it('submits bounded buy-box filters and opens property intelligence', async () => {
    const searchProperties = vi.fn<InvestorApi['searchProperties']>(async () => ({
      data: [
        {
          property: {
            schemaVersion: 1 as const,
            propertyId: '51000000-0000-4000-8000-000000000001',
            normalizedAddress: '101 Main St, Baton Rouge, LA 70801',
            stateCode: 'LA' as const,
            countyName: 'East Baton Rouge',
            propertyType: 'single_family',
            lifecycleStage: 'distressed',
            dataConfidenceScore: 0.9,
            unifiedScore: 88,
            arv: 240000,
            updatedAt: '2026-07-25T12:00:00.000Z',
          },
          relevance: null,
        },
      ],
      meta: { total: 1, totalRelation: 'eq' as const, limit: 50, nextCursor: null, tookMs: 2 },
    }));
    const getProperty = vi.fn<InvestorApi['getProperty']>(async () => ({
      data: {
        propertyId: '51000000-0000-4000-8000-000000000001',
        stateId: '1',
        countyId: '2',
        parcelId: null,
        normalizedAddress: '101 Main St, Baton Rouge, LA 70801',
        streetNumber: '101',
        streetName: 'Main St',
        unitNumber: null,
        city: 'Baton Rouge',
        stateCode: 'LA' as const,
        postalCode: '70801',
        latitude: 30.45,
        longitude: -91.18,
        propertyType: 'single_family' as const,
        propertySubtype: null,
        yearBuilt: 1980,
        bedrooms: 3,
        bathrooms: 2,
        buildingSqft: 1600,
        livingSqft: 1500,
        lotSqft: 7000,
        currentOwnerId: null,
        currentOccupancyStatus: 'vacant',
        currentLifecycleStage: 'distressed',
        dataConfidenceScore: 0.9,
        recordStatus: 'active' as const,
        archivedAt: null,
        firstSeenAt: '2026-01-01T00:00:00.000Z',
        lastSeenAt: '2026-07-25T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-07-25T00:00:00.000Z',
      },
    }));
    const api = fakeApi({ searchProperties, getProperty });
    render(<DiscoveryView api={api} />);

    expect(await screen.findByText('101 Main St, Baton Rouge, LA 70801')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('Address, city, or ZIP'), {
      target: { value: 'Baton Rouge' },
    });
    fireEvent.change(screen.getByLabelText('Market'), { target: { value: 'CA' } });
    fireEvent.change(screen.getByLabelText('Min. score'), { target: { value: '80' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => {
      const parameters = searchProperties.mock.calls.at(-1)![0];
      expect(parameters.get('query')).toBe('Baton Rouge');
      expect(parameters.get('stateCode')).toBe('CA');
      expect(parameters.get('minScore')).toBe('80');
      expect(parameters.get('limit')).toBe('50');
    });

    fireEvent.click(screen.getByRole('button', { name: /101 Main St/ }));
    expect(await screen.findByText('Data confidence')).toBeTruthy();
    expect(getProperty).toHaveBeenCalledWith(
      '51000000-0000-4000-8000-000000000001',
      expect.any(AbortSignal),
    );
  });
});
