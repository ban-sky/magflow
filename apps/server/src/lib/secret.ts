import { randomBytes } from 'node:crypto';
import type { Config } from '../config.js';
import type { Db } from '../db/index.js';

const SETTING_KEY = 'auth.jwt_secret';

/**
 * Resolves the JWT signing secret. `JWT_SECRET` wins; otherwise a random secret
 * is generated once and persisted so restarts keep sessions valid.
 */
export function resolveJwtSecret(config: Config, db: Db): Uint8Array {
  if (config.JWT_SECRET) {
    return Buffer.from(config.JWT_SECRET, 'utf8');
  }

  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(SETTING_KEY) as
    { value: string } | undefined;
  if (row?.value) {
    return Buffer.from(row.value, 'base64url');
  }

  const secret = randomBytes(48);
  db.prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)').run(
    SETTING_KEY,
    secret.toString('base64url'),
    new Date().toISOString(),
  );
  return secret;
}
