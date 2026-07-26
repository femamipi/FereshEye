BEGIN;

REVOKE SELECT (created_at) ON TABLE auction_events FROM eagleeye_runtime;

COMMIT;
