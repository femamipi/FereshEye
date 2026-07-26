BEGIN;

GRANT SELECT (created_at) ON TABLE auction_events TO eagleeye_runtime;

COMMIT;
