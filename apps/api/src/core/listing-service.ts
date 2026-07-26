import { z } from 'zod';
import type { ListingPriceEvent, ListingResource, ListingStatusEvent } from '@eagleeye/shared';
import type { TenantTransactionRunner } from './database.js';

export const listingHistoryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(250).default(100),
});

interface ListingRow {
  mls_listing_id: string;
  mls_number: string | null;
  listing_status: string;
  property_type: string | null;
  list_price: string | number | null;
  original_list_price: string | number | null;
  close_price: string | number | null;
  listing_date: Date | string | null;
  pending_date: Date | string | null;
  close_date: Date | string | null;
  expiration_date: Date | string | null;
  days_on_market: number | null;
  cumulative_days_on_market: number | null;
  brokerage_name: string | null;
  source_url: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface PriceRow {
  price_history_id: string;
  mls_listing_id: string;
  change_date: Date | string;
  previous_price: string | number | null;
  new_price: string | number;
  price_change_amount: string | number | null;
  price_change_pct: string | number | null;
  event_type: string;
}

interface StatusRow {
  listing_status_history_id: string;
  mls_listing_id: string;
  previous_status: string | null;
  new_status: string;
  status_changed_at: Date | string;
}

function numberOrNull(value: string | number | null): number | null {
  return value === null ? null : Number(value);
}

function dateOrNull(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString().slice(0, 10);
}

export interface ListingHistory {
  listings: ListingResource[];
  priceHistory: ListingPriceEvent[];
  statusHistory: ListingStatusEvent[];
}

export interface ListingService {
  history(tenantId: string, propertyId: string, limit: number): Promise<ListingHistory>;
}

export class PostgresListingService implements ListingService {
  public constructor(private readonly transactions: TenantTransactionRunner) {}

  public async history(
    tenantId: string,
    propertyId: string,
    limit: number,
  ): Promise<ListingHistory> {
    return this.transactions.read(tenantId, async (client) => {
      const listings = await client.query<ListingRow>(
        `SELECT mls_listing_id, mls_number, listing_status, property_type,
                list_price, original_list_price, close_price, listing_date,
                pending_date, close_date, expiration_date, days_on_market,
                cumulative_days_on_market, brokerage_name, source_url,
                created_at, updated_at
         FROM mls_listings AS listing
         WHERE property_id = $1
           AND app_can_access_data_source(listing.data_source_id)
         ORDER BY listing_date DESC NULLS LAST, created_at DESC, mls_listing_id DESC
         LIMIT $2;`,
        [propertyId, limit],
      );
      const prices = await client.query<PriceRow>(
        `SELECT price.price_history_id, price.mls_listing_id, price.change_date,
                price.previous_price, price.new_price, price.price_change_amount,
                price.price_change_pct, price.event_type
         FROM mls_price_history AS price
         JOIN mls_listings AS listing ON listing.mls_listing_id = price.mls_listing_id
         WHERE price.property_id = $1
           AND app_can_access_data_source(listing.data_source_id)
         ORDER BY change_date DESC, price_history_id DESC
         LIMIT $2;`,
        [propertyId, limit],
      );
      const statuses = await client.query<StatusRow>(
        `SELECT history.listing_status_history_id, history.mls_listing_id,
                history.previous_status, history.new_status, history.status_changed_at
         FROM listing_status_history AS history
         JOIN mls_listings AS listing ON listing.mls_listing_id = history.mls_listing_id
         WHERE history.property_id = $1
           AND app_can_access_data_source(listing.data_source_id)
         ORDER BY status_changed_at DESC, listing_status_history_id DESC
         LIMIT $2;`,
        [propertyId, limit],
      );

      return {
        listings: listings.rows.map((row) => ({
          listingId: row.mls_listing_id,
          mlsNumber: row.mls_number,
          listingStatus: row.listing_status,
          propertyType: row.property_type,
          listPrice: numberOrNull(row.list_price),
          originalListPrice: numberOrNull(row.original_list_price),
          closePrice: numberOrNull(row.close_price),
          listingDate: dateOrNull(row.listing_date),
          pendingDate: dateOrNull(row.pending_date),
          closeDate: dateOrNull(row.close_date),
          expirationDate: dateOrNull(row.expiration_date),
          daysOnMarket: row.days_on_market,
          cumulativeDaysOnMarket: row.cumulative_days_on_market,
          brokerageName: row.brokerage_name,
          sourceUrl: row.source_url,
          createdAt: new Date(row.created_at).toISOString(),
          updatedAt: new Date(row.updated_at).toISOString(),
        })),
        priceHistory: prices.rows.map((row) => ({
          priceHistoryId: row.price_history_id,
          listingId: row.mls_listing_id,
          changedAt: new Date(row.change_date).toISOString(),
          previousPrice: numberOrNull(row.previous_price),
          newPrice: Number(row.new_price),
          changeAmount: numberOrNull(row.price_change_amount),
          changePercent: numberOrNull(row.price_change_pct),
          eventType: row.event_type,
        })),
        statusHistory: statuses.rows.map((row) => ({
          statusHistoryId: row.listing_status_history_id,
          listingId: row.mls_listing_id,
          previousStatus: row.previous_status,
          newStatus: row.new_status,
          changedAt: new Date(row.status_changed_at).toISOString(),
        })),
      };
    });
  }
}
