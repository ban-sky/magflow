import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/index.js';

const cleanups: Array<() => Promise<void> | void> = [];

function setup() {
  const db = openDatabase(':memory:');
  const config = loadConfig({ NODE_ENV: 'test' });
  const app = buildApp({ config, db });

  cleanups.push(async () => {
    await app.close();
    db.close();
  });

  return { app, db };
}

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    await cleanup?.();
  }
});

const PASSWORD = 'correct-horse-9';

async function register(app: FastifyInstance, username = 'admin', password = PASSWORD) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password },
  });
  return response;
}

async function login(app: FastifyInstance, username: string, password = PASSWORD) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { username, password },
  });
}

async function me(app: FastifyInstance, accessToken?: string) {
  return app.inject({
    method: 'GET',
    url: '/api/v1/auth/me',
    headers: accessToken ? { authorization: `Bearer ${accessToken}` } : {},
  });
}

describe('registration', () => {
  it('promotes the first account to admin and returns a token pair', async () => {
    const { app } = setup();
    const response = await register(app);

    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.user.role).toBe('admin');
    expect(body.user.username).toBe('admin');
    expect(typeof body.accessToken).toBe('string');
    expect(typeof body.refreshToken).toBe('string');

    const profile = await me(app, body.accessToken);
    expect(profile.statusCode).toBe(200);
    expect(profile.json()).toMatchObject({ username: 'admin', role: 'admin' });
  });

  it('closes registration after the first account exists', async () => {
    const { app } = setup();
    await register(app);
    const second = await register(app, 'member-one');

    expect(second.statusCode).toBe(403);
    expect(second.json().error.code).toBe('registration_closed');
  });

  it('rejects weak passwords with a validation error', async () => {
    const { app } = setup();
    const response = await register(app, 'admin', 'short');

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('validation_error');
  });

  it('does not store the password in plaintext', async () => {
    const { app, db } = setup();
    await register(app);
    const row = db.prepare('SELECT password_hash FROM users LIMIT 1').get() as {
      password_hash: string;
    };

    expect(row.password_hash).toMatch(/^scrypt\$/);
    expect(row.password_hash).not.toContain(PASSWORD);
  });
});

describe('login and tokens', () => {
  it('logs in with valid credentials and rejects bad ones', async () => {
    const { app } = setup();
    await register(app);

    const ok = await login(app, 'admin');
    expect(ok.statusCode).toBe(200);

    const bad = await login(app, 'admin', 'wrong-password');
    expect(bad.statusCode).toBe(401);
    expect(bad.json().error.code).toBe('invalid_credentials');

    const unknown = await login(app, 'nobody');
    expect(unknown.statusCode).toBe(401);
    expect(unknown.json().error.code).toBe('invalid_credentials');
  });

  it('requires a bearer token for protected routes', async () => {
    const { app } = setup();
    const response = await me(app);

    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe('missing_token');
  });

  it('rotates refresh tokens and revokes every session when one is replayed', async () => {
    const { app } = setup();
    const first = await register(app);
    const firstTokens = first.json();

    const refreshed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: firstTokens.refreshToken },
    });
    expect(refreshed.statusCode).toBe(200);
    const secondTokens = refreshed.json();
    expect(secondTokens.refreshToken).not.toBe(firstTokens.refreshToken);

    const replay = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: firstTokens.refreshToken },
    });
    expect(replay.statusCode).toBe(401);
    expect(replay.json().error.code).toBe('refresh_reuse');

    const afterReplay = await me(app, secondTokens.accessToken);
    expect(afterReplay.statusCode).toBe(401);
    expect(afterReplay.json().error.code).toBe('session_revoked');
  });

  it('revokes the session on logout', async () => {
    const { app } = setup();
    const tokens = (await register(app)).json();

    const logout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      payload: { refreshToken: tokens.refreshToken },
    });
    expect(logout.statusCode).toBe(204);

    const refreshed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: tokens.refreshToken },
    });
    expect(refreshed.statusCode).toBe(401);
  });

  it('locks out logins after too many failures', async () => {
    const { app } = setup();
    await register(app);

    for (let attempt = 0; attempt < 10; attempt += 1) {
      await login(app, 'admin', 'wrong-password');
    }

    const blocked = await login(app, 'admin', PASSWORD);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe('rate_limited');
  });
});

describe('user administration', () => {
  it('lets admins create users and members hit 403 on admin routes', async () => {
    const { app } = setup();
    const admin = (await register(app)).json();

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { authorization: `Bearer ${admin.accessToken}` },
      payload: { username: 'viewer', password: PASSWORD, role: 'member' },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().role).toBe('member');

    const memberLogin = await login(app, 'viewer');
    expect(memberLogin.statusCode).toBe(200);
    const memberToken = memberLogin.json().accessToken as string;

    const forbiddenList = await app.inject({
      method: 'GET',
      url: '/api/v1/users',
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(forbiddenList.statusCode).toBe(403);
    expect(forbiddenList.json().error.code).toBe('admin_required');

    const adminList = await app.inject({
      method: 'GET',
      url: '/api/v1/users',
      headers: { authorization: `Bearer ${admin.accessToken}` },
    });
    expect(adminList.statusCode).toBe(200);
    expect(adminList.json().users).toHaveLength(2);
  });

  it('disabling a user blocks login and invalidates existing tokens', async () => {
    const { app } = setup();
    const admin = (await register(app)).json();
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { authorization: `Bearer ${admin.accessToken}` },
      payload: { username: 'viewer', password: PASSWORD, role: 'member' },
    });
    const viewer = created.json();
    const viewerLogin = await login(app, 'viewer');
    const viewerToken = viewerLogin.json().accessToken as string;

    const disabled = await app.inject({
      method: 'PATCH',
      url: `/api/v1/users/${viewer.id}`,
      headers: { authorization: `Bearer ${admin.accessToken}` },
      payload: { disabled: true },
    });
    expect(disabled.statusCode).toBe(200);
    expect(disabled.json().disabled).toBe(true);

    const loginAttempt = await login(app, 'viewer');
    expect(loginAttempt.statusCode).toBe(403);
    expect(loginAttempt.json().error.code).toBe('account_disabled');

    const staleToken = await me(app, viewerToken);
    expect(staleToken.statusCode).toBe(403);
  });

  it('refuses to demote the last admin', async () => {
    const { app } = setup();
    const admin = (await register(app)).json();

    const response = await app.inject({
      method: 'PATCH',
      url: `/api/v1/users/${admin.user.id}`,
      headers: { authorization: `Bearer ${admin.accessToken}` },
      payload: { role: 'member' },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('last_admin');
  });

  it('invalidates sessions after a password reset', async () => {
    const { app } = setup();
    const admin = (await register(app)).json();
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { authorization: `Bearer ${admin.accessToken}` },
      payload: { username: 'viewer', password: PASSWORD, role: 'member' },
    });
    const viewerId = created.json().id as string;
    const viewerToken = (await login(app, 'viewer')).json().accessToken as string;

    const reset = await app.inject({
      method: 'POST',
      url: `/api/v1/users/${viewerId}/password`,
      headers: { authorization: `Bearer ${admin.accessToken}` },
      payload: { password: 'brand-new-password' },
    });
    expect(reset.statusCode).toBe(204);

    const stale = await me(app, viewerToken);
    expect(stale.statusCode).toBe(401);

    const fresh = await login(app, 'viewer', 'brand-new-password');
    expect(fresh.statusCode).toBe(200);
  });
});
