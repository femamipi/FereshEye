import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InvestorApi } from '../api.js';
import { fakeApi } from '../test/fakes.js';
import { ReportsView } from './ReportsView.js';

describe('reporting view', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders acquisition performance and explains read-only export access', async () => {
    const api = fakeApi({
      getAcquisitionSummary: vi.fn(async () => ({
        data: {
          generatedAt: '2026-07-25T12:00:00.000Z',
          alerts: { total: 5, unread: 2, critical: 1 },
          leads: { total: 10, new: 3, qualified: 2, converted: 4, dismissed: 1 },
          deals: {
            total: 5,
            active: 2,
            acquired: 2,
            lost: 1,
            withdrawn: 0,
            activeTargetOfferTotal: 300000,
            acquiredPriceTotal: 280000,
          },
          tasks: { open: 4, blocked: 1, overdue: 2 },
          reviews: { open: 2, critical: 1 },
          conversionRate: 0.4,
          winRate: 2 / 3,
        },
      })),
    });
    render(<ReportsView api={api} canExport={false} />);

    expect(await screen.findByText('40%')).toBeTruthy();
    expect(screen.getByText('67%')).toBeTruthy();
    expect(screen.getByText('$300,000')).toBeTruthy();
    expect(screen.getByText('Your role can view reports but cannot export data.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Opportunities' })).toBeNull();
  });

  it('downloads a state and score bounded opportunity export', async () => {
    const exportCsv = vi.fn<InvestorApi['exportCsv']>(async () => new Blob(['csv']));
    const createObjectURL = vi.fn(() => 'blob:report');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const api = fakeApi({ exportCsv });
    render(<ReportsView api={api} canExport />);

    fireEvent.click(await screen.findByRole('button', { name: 'CA' }));
    fireEvent.change(screen.getByLabelText('Minimum opportunity score'), {
      target: { value: '82' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Opportunities' }));

    await waitFor(() => expect(exportCsv).toHaveBeenCalledOnce());
    const [kind, query] = exportCsv.mock.calls[0]!;
    expect(kind).toBe('opportunities');
    expect(Object.fromEntries(query)).toEqual({ limit: '1000', stateCode: 'CA', minScore: '82' });
    expect(createObjectURL).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:report');
  });
});
