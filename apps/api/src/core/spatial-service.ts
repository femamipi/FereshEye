import { z } from 'zod';
import type { PropertyMapFeature, PropertySpatialContextResource } from '@eagleeye/shared';
import { notFound } from '../errors.js';
import type { TenantTransactionRunner } from './database.js';

export const viewportQuerySchema = z
  .object({
    minLongitude: z.coerce.number().min(-180).max(180),
    minLatitude: z.coerce.number().min(-90).max(90),
    maxLongitude: z.coerce.number().min(-180).max(180),
    maxLatitude: z.coerce.number().min(-90).max(90),
    limit: z.coerce.number().int().min(1).max(1000).default(500),
    cursor: z.string().uuid().optional(),
  })
  .superRefine((value, context) => {
    if (
      value.maxLongitude <= value.minLongitude ||
      value.maxLatitude <= value.minLatitude ||
      value.maxLongitude - value.minLongitude > 1 ||
      value.maxLatitude - value.minLatitude > 1 ||
      (value.maxLongitude - value.minLongitude) * (value.maxLatitude - value.minLatitude) > 1
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Viewport bounds must be ordered and span no more than one degree',
      });
    }
  });

export type ViewportQuery = z.infer<typeof viewportQuerySchema>;

interface JsonRow {
  [key: string]: unknown;
  item: unknown;
}

export interface PropertyMapResult {
  features: PropertyMapFeature[];
  nextCursor: string | null;
}

export interface SpatialService {
  getContext(tenantId: string, propertyId: string): Promise<PropertySpatialContextResource>;
  listViewport(tenantId: string, query: ViewportQuery): Promise<PropertyMapResult>;
}

const sourceAllowed = (alias: string): string =>
  `(${alias}.data_source_id IS NULL OR app_can_access_data_source(${alias}.data_source_id))`;

export class PostgresSpatialService implements SpatialService {
  public constructor(private readonly transactions: TenantTransactionRunner) {}

  public async getContext(
    tenantId: string,
    propertyId: string,
  ): Promise<PropertySpatialContextResource> {
    return this.transactions.read(tenantId, async (client) => {
      const result = await client.query<JsonRow>(
        `SELECT jsonb_build_object(
           'propertyId', property.property_id,
           'coordinate', CASE WHEN property.geom IS NULL THEN NULL ELSE jsonb_build_object(
             'latitude', ST_Y(property.geom),
             'longitude', ST_X(property.geom),
             'method', property.canonical_coordinate_method,
             'observedAt', property.canonical_coordinate_observed_at
           ) END,
           'neighborhoods', COALESCE((
             SELECT jsonb_agg(jsonb_build_object(
               'neighborhoodId', neighborhood.neighborhood_id,
               'name', neighborhood.name,
               'type', neighborhood.neighborhood_type,
               'matchMethod', assignment.match_method,
               'confidenceScore', assignment.confidence_score,
               'statistics', statistic.item
             ) ORDER BY neighborhood.neighborhood_type, neighborhood.name)
             FROM property_neighborhoods assignment
             JOIN neighborhoods neighborhood
               ON neighborhood.neighborhood_id = assignment.neighborhood_id
             LEFT JOIN LATERAL (
               SELECT jsonb_build_object(
                 'periodStart', stats.period_start,
                 'periodEnd', stats.period_end,
                 'medianSalePrice', stats.median_sale_price,
                 'medianPricePerSqft', stats.median_price_per_sqft,
                 'salesCount', stats.sales_count,
                 'monthsSupply', stats.months_supply,
                 'medianDaysOnMarket', stats.median_dom,
                 'medianRent', stats.rent_median,
                 'priceGrowthYoy', stats.price_growth_yoy,
                 'vacancyRate', stats.vacancy_rate
               ) AS item
               FROM neighborhood_statistics stats
               WHERE stats.neighborhood_id = neighborhood.neighborhood_id
                 AND ${sourceAllowed('stats')}
               ORDER BY stats.period_end DESC, stats.neighborhood_stat_id DESC
               LIMIT 1
             ) statistic ON true
             WHERE assignment.property_id = property.property_id
           ), '[]'::jsonb),
           'schools', COALESCE((
             SELECT jsonb_agg(jsonb_build_object(
               'schoolId', school.school_id,
               'name', school.school_name,
               'type', school.school_type,
               'district', school.district_name,
               'schoolYear', assignment.school_year,
               'distanceMiles', assignment.distance_miles,
               'assignmentMethod', assignment.assignment_method,
               'confidenceScore', assignment.confidence_score,
               'rating', rating.item
             ) ORDER BY school.school_type, school.school_name)
             FROM property_school_assignments assignment
             JOIN schools school ON school.school_id = assignment.school_id
             LEFT JOIN LATERAL (
               SELECT jsonb_build_object(
                 'year', school_rating.rating_year,
                 'overall', school_rating.overall_rating,
                 'academic', school_rating.academic_rating,
                 'equity', school_rating.equity_rating
               ) AS item
               FROM school_ratings school_rating
               WHERE school_rating.school_id = school.school_id
                 AND ${sourceAllowed('school_rating')}
               ORDER BY school_rating.rating_year DESC, school_rating.school_rating_id DESC
               LIMIT 1
             ) rating ON true
             WHERE assignment.property_id = property.property_id
               AND ${sourceAllowed('school')}
           ), '[]'::jsonb),
           'crime', (
             SELECT jsonb_build_object(
               'periodStart', statistic.period_start,
               'periodEnd', statistic.period_end,
               'radiusMiles', statistic.radius_miles,
               'totalIncidents', statistic.total_incidents,
               'violentIncidents', statistic.violent_incidents,
               'propertyIncidents', statistic.property_incidents,
               'crimeIndex', statistic.crime_index,
               'countyPercentile', statistic.percentile_county
             )
             FROM property_crime_statistics statistic
             WHERE statistic.property_id = property.property_id
             ORDER BY statistic.period_end DESC, statistic.calculated_at DESC
             LIMIT 1
           ),
           'flood', (
             SELECT jsonb_build_object(
               'zoneCode', risk.zone_code,
               'specialFloodHazardArea', risk.in_special_flood_hazard_area,
               'annualProbability', risk.annual_probability,
               'riskScore', risk.risk_score,
               'effectiveDate', risk.effective_date
             )
             FROM property_flood_risk risk
             LEFT JOIN flood_zones zone ON zone.flood_zone_id = risk.flood_zone_id
             WHERE risk.property_id = property.property_id
               AND (zone.flood_zone_id IS NULL OR ${sourceAllowed('zone')})
             ORDER BY risk.effective_date DESC, risk.calculated_at DESC
             LIMIT 1
           ),
           'hazards', COALESCE((
             SELECT jsonb_agg(jsonb_build_object(
               'type', exposure.hazard_type,
               'severity', exposure.severity,
               'exposureScore', exposure.exposure_score,
               'distanceMiles', exposure.distance_to_zone_miles,
               'intersects', exposure.intersects_zone
             ) ORDER BY exposure.exposure_score DESC, exposure.hazard_type)
             FROM property_hazard_exposures exposure
             JOIN hazard_zones zone ON zone.hazard_zone_id = exposure.hazard_zone_id
             WHERE exposure.property_id = property.property_id
               AND ${sourceAllowed('zone')}
           ), '[]'::jsonb),
           'environmentalRisks', COALESCE((
             SELECT jsonb_agg(jsonb_build_object(
               'type', risk.risk_type,
               'distanceMiles', risk.distance_miles,
               'riskScore', risk.risk_score,
               'severity', risk.severity,
               'evidence', risk.evidence
             ) ORDER BY risk.risk_score DESC, risk.risk_type)
             FROM property_environmental_risks risk
             LEFT JOIN environmental_sites site
               ON site.environmental_site_id = risk.environmental_site_id
             WHERE risk.property_id = property.property_id
               AND (site.environmental_site_id IS NULL OR ${sourceAllowed('site')})
           ), '[]'::jsonb)
         ) AS item
         FROM properties property
         WHERE property.property_id = $1
           AND property.record_status = 'active';`,
        [propertyId],
      );
      if (!result.rows[0]) throw notFound('Property spatial context not found');
      return result.rows[0].item as PropertySpatialContextResource;
    });
  }

  public async listViewport(tenantId: string, query: ViewportQuery): Promise<PropertyMapResult> {
    return this.transactions.read(tenantId, async (client) => {
      const result = await client.query<JsonRow>(
        `SELECT jsonb_build_object(
           'type', 'Feature',
           'geometry', ST_AsGeoJSON(property.geom)::jsonb,
           'properties', jsonb_build_object(
             'propertyId', property.property_id,
             'normalizedAddress', property.normalized_address,
             'stateCode', property.state_code,
             'propertyType', property.property_type,
             'unifiedScore', score.unified_score
           )
         ) AS item
         FROM properties property
         LEFT JOIN LATERAL (
           SELECT property_score.unified_score
           FROM property_scores property_score
           WHERE property_score.property_id = property.property_id
           ORDER BY property_score.scored_at DESC, property_score.property_score_id DESC
           LIMIT 1
         ) score ON true
         WHERE property.record_status = 'active'
           AND property.geom IS NOT NULL
           AND property.geom && ST_MakeEnvelope($1, $2, $3, $4, 4326)
           AND ST_Intersects(property.geom, ST_MakeEnvelope($1, $2, $3, $4, 4326))
           AND ($5::uuid IS NULL OR property.property_id > $5)
         ORDER BY property.property_id
         LIMIT $6;`,
        [
          query.minLongitude,
          query.minLatitude,
          query.maxLongitude,
          query.maxLatitude,
          query.cursor ?? null,
          query.limit + 1,
        ],
      );
      const hasNext = result.rows.length > query.limit;
      const rows = result.rows.slice(0, query.limit);
      const features = rows.map((row) => row.item as PropertyMapFeature);
      return {
        features,
        nextCursor: hasNext ? (features.at(-1)?.properties.propertyId ?? null) : null,
      };
    });
  }
}
