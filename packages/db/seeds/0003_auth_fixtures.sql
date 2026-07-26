INSERT INTO auth_identities (
  auth_identity_id,
  user_id,
  issuer,
  subject
)
VALUES (
  '24000000-0000-4000-8000-000000000001',
  '21000000-0000-4000-8000-000000000001',
  'https://identity.eagleeye.local/',
  'demo-analyst'
)
ON CONFLICT (issuer, subject) DO UPDATE
SET user_id = EXCLUDED.user_id,
    updated_at = now();
