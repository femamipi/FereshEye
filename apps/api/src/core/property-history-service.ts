import { z } from 'zod';
import type { PropertyTimelineEvent, PropertyTimelineEventType } from '@eagleeye/shared';
import type { TenantTransactionRunner } from './database.js';

export const timelineQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(250).default(100),
});

interface TimelineRow {
  event_id: string;
  event_type: PropertyTimelineEventType;
  occurred_at: Date | string;
  summary: string;
  details: Record<string, unknown> | null;
}

export interface PropertyHistoryService {
  getTimeline(
    tenantId: string,
    propertyId: string,
    limit: number,
  ): Promise<PropertyTimelineEvent[]>;
}

export class PostgresPropertyHistoryService implements PropertyHistoryService {
  public constructor(private readonly transactions: TenantTransactionRunner) {}

  public async getTimeline(
    tenantId: string,
    propertyId: string,
    limit: number,
  ): Promise<PropertyTimelineEvent[]> {
    return this.transactions.read(tenantId, async (client) => {
      const result = await client.query<TimelineRow>(
        `SELECT event_id, event_type, occurred_at, summary, details
         FROM (
           SELECT ownership_history_id AS event_id,
                  'ownership_transfer'::text AS event_type,
                  COALESCE(transfer_date, recording_date, created_at::date)::timestamptz AS occurred_at,
                  'Ownership transferred'::text AS summary,
                  jsonb_build_object(
                    'previousOwnerId', previous_owner_id,
                    'newOwnerId', new_owner_id,
                    'salePrice', sale_price,
                    'deedType', deed_type,
                    'foreclosureRelated', foreclosure_related_flag
                  ) AS details
           FROM ownership_history
           WHERE property_id = $1
             AND app_can_access_data_source(data_source_id)
           UNION ALL
           SELECT listing_status_history_id, 'listing_status',
                  status_changed_at, 'Listing status changed',
                  jsonb_build_object('previousStatus', previous_status, 'newStatus', new_status)
           FROM listing_status_history history
           JOIN mls_listings listing ON listing.mls_listing_id = history.mls_listing_id
           WHERE history.property_id = $1
             AND app_can_access_data_source(listing.data_source_id)
           UNION ALL
           SELECT price_history_id, 'listing_price',
                  change_date, 'Listing price changed',
                  jsonb_build_object(
                    'previousPrice', previous_price,
                    'newPrice', new_price,
                    'changeAmount', price_change_amount,
                    'changePercent', price_change_pct,
                    'eventType', event_type
                  )
           FROM mls_price_history price
           JOIN mls_listings listing ON listing.mls_listing_id = price.mls_listing_id
           WHERE price.property_id = $1
             AND app_can_access_data_source(listing.data_source_id)
           UNION ALL
           SELECT tax_delinquency_event_id, 'tax_delinquency',
                  event_date::timestamptz, 'Tax delinquency event',
                  jsonb_build_object(
                    'eventType', event_type,
                    'amount', delinquent_amount,
                    'status', status,
                    'redemptionDeadline', redemption_deadline,
                    'taxSaleDate', tax_sale_date
                  )
           FROM tax_delinquency_events
           WHERE property_id = $1
             AND app_can_access_data_source(data_source_id)
           UNION ALL
           SELECT foreclosure_event_id, 'foreclosure',
                  event_date::timestamptz, 'Foreclosure event',
                  jsonb_build_object(
                    'eventType', event_type,
                    'status', event_status,
                    'unpaidBalance', unpaid_balance,
                    'defaultAmount', default_amount,
                    'auctionDate', auction_date
                  )
           FROM foreclosure_events
           WHERE property_id = $1
             AND app_can_access_data_source(data_source_id)
           UNION ALL
           SELECT auction_event_id, 'auction',
                  COALESCE(auction_date::timestamptz, created_at), 'Auction event',
                  jsonb_build_object(
                    'type', auction_type,
                    'status', auction_status,
                    'openingBid', opening_bid,
                    'finalBid', final_bid
                  )
           FROM auction_events
           WHERE property_id = $1
             AND app_can_access_data_source(auction_source_id)
           UNION ALL
           SELECT legal_event_id, 'legal',
                  COALESCE(filing_date, recording_date, created_at::date)::timestamptz,
                  'Legal event',
                  jsonb_build_object(
                    'eventType', event_type,
                    'status', event_status,
                    'jurisdiction', jurisdiction,
                    'caseNumber', case_number
                  )
           FROM legal_events
           WHERE property_id = $1
             AND app_can_access_data_source(data_source_id)
           UNION ALL
           SELECT lifecycle_event_id, 'lifecycle',
                  created_at, 'Lifecycle stage changed',
                  jsonb_build_object(
                    'previousStage', previous_stage,
                    'newStage', new_stage,
                    'reason', transition_reason,
                    'automated', automated
                  )
           FROM property_lifecycle_events
           WHERE property_id = $1 AND tenant_id = app_current_tenant_id()
         ) timeline
         ORDER BY occurred_at DESC, event_id DESC
         LIMIT $2;`,
        [propertyId, limit],
      );

      return result.rows.map((row) => ({
        eventId: row.event_id,
        eventType: row.event_type,
        occurredAt: new Date(row.occurred_at).toISOString(),
        summary: row.summary,
        details: row.details ?? {},
      }));
    });
  }
}
