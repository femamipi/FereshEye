import { ArcGisFeatureServiceConnector, type ArcGisConnectorConfig } from './connectors/arcgis.js';
import {
  LicensedJsonConnector,
  type CredentialResolver,
  type LicensedJsonConnectorConfig,
} from './connectors/licensed-json.js';
import { SocrataConnector, type SocrataConnectorConfig } from './connectors/socrata.js';
import { SecureHttpClient } from './http.js';
import type { SourceRateLimitCoordinator } from './rate-limit.js';
import type { ApprovedSource } from './repository.js';
import type { ConnectorFactory } from './runner.js';

export interface ConnectorRegistryOptions {
  rateLimitCoordinator: SourceRateLimitCoordinator;
  credentialResolver?: CredentialResolver;
  fetchImplementation?: typeof fetch;
}

export function createConnectorFactory(options: ConnectorRegistryOptions): ConnectorFactory {
  return (source: ApprovedSource) => {
    const http = new SecureHttpClient({
      baseUrl: source.config.baseUrl,
      requestTimeoutMs: source.config.requestTimeoutMs,
      maxResponseBytes: source.config.maxResponseBytes,
      rateLimitPerMinute: source.config.rateLimitPerMinute,
      fetchImplementation: options.fetchImplementation,
      rateGate: options.rateLimitCoordinator.forSource(
        source.dataSourceId,
        source.config.rateLimitPerMinute,
      ),
    });

    switch (source.config.connectorType) {
      case 'arcgis_feature_service':
        return new ArcGisFeatureServiceConnector(
          source.config.configuration as ArcGisConnectorConfig,
          source.license,
          http,
        );
      case 'socrata':
        return new SocrataConnector(
          source.config.configuration as SocrataConnectorConfig,
          source.license,
          http,
        );
      case 'licensed_json':
        if (!options.credentialResolver || !source.config.credentialSecretRef) {
          throw new TypeError(
            'Licensed connector requires a credential resolver and secret reference',
          );
        }
        return new LicensedJsonConnector(
          source.config.configuration as LicensedJsonConnectorConfig,
          source.config.credentialSecretRef,
          source.license,
          options.credentialResolver,
          http,
        );
    }
  };
}
