import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';
import type {
  AuthUser,
  CreateUserInput,
  LoginInput,
  RegisterInput,
  Role,
  TokenPair,
  UpdateUserInput,
  UserPublic,
} from '@magflow/shared';
import type { Db } from '../db/index.js';
import { conflict, forbidden, notFound, tooManyRequests, unauthorized } from '../lib/errors.js';
import { dummyPasswordHash, hashPassword, verifyPassword } from '../lib/password.js';

const ISSUER = 'magflow';
const AUDIENCE = 'magflow-web';
const ACCESS_TTL_SEC = 15 * 60;
const REFRESH_TTL_SEC = 30 * 24 * 60 * 60;
const USER_COLUMNS =
  'id, username, display_name, password_hash, role, created_at, disabled_at, token_version';

export interface AuthContext {
  userAgent?: string | undefined;
  ip?: string | undefined;
}

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  role: Role;
  created_at: string;
  disabled_at: string | null;
  token_version: number;
}

interface RefreshRow {
  id: string;
  user_id: string;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
}

export interface AuthServiceOptions {
  db: Db;
  secret: Uint8Array;
  accessTtlSec?: number;
  refreshTtlSec?: number;
}

export class LoginThrottle {
  private readonly attempts = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly maxAttempts = 10,
    private readonly windowMs = 5 * 60_000,
  ) {}

  assertAllowed(key: string, now = Date.now()): void {
    const entry = this.attempts.get(key);
    if (!entry) {
      return;
    }
    if (entry.resetAt <= now) {
      this.attempts.delete(key);
      return;
    }
    if (entry.count >= this.maxAttempts) {
      throw tooManyRequests('登录尝试过于频繁，请 5 分钟后再试');
    }
  }

  recordFailure(key: string, now = Date.now()): void {
    const entry = this.attempts.get(key);
    if (!entry || entry.resetAt <= now) {
      this.attempts.set(key, { count: 1, resetAt: now + this.windowMs });
      return;
    }
    entry.count += 1;
  }

  recordSuccess(key: string): void {
    this.attempts.delete(key);
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function toPublic(row: UserRow): UserPublic {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    disabled: row.disabled_at !== null,
    createdAt: row.created_at,
  };
}

function toAuthUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
  };
}

export class AuthService {
  private readonly db: Db;
  private readonly secret: Uint8Array;
  private readonly accessTtlSec: number;
  private readonly refreshTtlSec: number;
  private readonly throttle = new LoginThrottle();

  constructor(options: AuthServiceOptions) {
    this.db = options.db;
    this.secret = options.secret;
    this.accessTtlSec = options.accessTtlSec ?? ACCESS_TTL_SEC;
    this.refreshTtlSec = options.refreshTtlSec ?? REFRESH_TTL_SEC;
  }

  async register(input: RegisterInput, context: AuthContext = {}): Promise<TokenPair> {
    const count = this.userCount();
    if (count > 0 && !this.allowRegistration()) {
      throw forbidden('管理员已关闭注册，请联系管理员开通账号', 'registration_closed');
    }

    const existing = this.db.prepare('SELECT id FROM users WHERE username = ?').get(input.username);
    if (existing) {
      throw conflict('用户名已被占用', 'username_taken');
    }

    const now = new Date().toISOString();
    const id = randomUUID();
    const passwordHash = await hashPassword(input.password);
    this.db
      .prepare(
        'INSERT INTO users (id, username, display_name, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        id,
        input.username,
        input.displayName ?? input.username,
        passwordHash,
        count === 0 ? 'admin' : 'member',
        now,
        now,
      );

    return this.issueTokens(this.requireUser(id), context);
  }

  async login(input: LoginInput, context: AuthContext = {}): Promise<TokenPair> {
    const key = `${context.ip ?? 'unknown'}|${input.username.toLowerCase()}`;
    this.throttle.assertAllowed(key);

    const row = this.findByUsername(input.username);
    const isValid = await verifyPassword(input.password, row?.password_hash ?? dummyPasswordHash());
    if (!row || !isValid) {
      this.throttle.recordFailure(key);
      throw unauthorized('用户名或密码不正确', 'invalid_credentials');
    }
    if (row.disabled_at) {
      throw forbidden('账号已被管理员禁用', 'account_disabled');
    }

    this.throttle.recordSuccess(key);
    return this.issueTokens(row, context);
  }

  async refresh(refreshToken: string, context: AuthContext = {}): Promise<TokenPair> {
    const hash = sha256(refreshToken);
    const row = this.db.prepare('SELECT * FROM refresh_tokens WHERE token_hash = ?').get(hash) as
      RefreshRow | undefined;

    if (!row) {
      throw unauthorized('登录状态无效，请重新登录', 'invalid_refresh_token');
    }

    const now = Date.now();
    if (row.revoked_at) {
      this.revokeSessions(row.user_id);
      throw unauthorized('检测到登录凭据被重复使用，已注销全部会话', 'refresh_reuse');
    }
    if (Date.parse(row.expires_at) <= now) {
      throw unauthorized('登录已过期，请重新登录', 'refresh_expired');
    }

    const user = this.findUser(row.user_id);
    if (!user) {
      throw unauthorized('账号不存在', 'user_not_found');
    }
    if (user.disabled_at) {
      throw forbidden('账号已被管理员禁用', 'account_disabled');
    }

    this.db
      .prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE id = ?')
      .run(new Date(now).toISOString(), row.id);

    return this.issueTokens(user, context);
  }

  async logout(refreshToken: string): Promise<void> {
    this.db
      .prepare(
        'UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL',
      )
      .run(new Date().toISOString(), sha256(refreshToken));
  }

  async authenticateToken(token: string): Promise<AuthUser> {
    let payload: { sub?: string; ver?: unknown };
    try {
      const verified = await jwtVerify(token, this.secret, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ['HS256'],
      });
      payload = verified.payload;
    } catch (error) {
      if (error instanceof Error && error.name === 'JWTExpired') {
        throw unauthorized('登录已过期，请重新登录', 'access_expired');
      }
      throw unauthorized('登录凭据无效', 'invalid_token');
    }

    const userId = payload.sub;
    if (!userId) {
      throw unauthorized('登录凭据无效', 'invalid_token');
    }

    const user = this.findUser(userId);
    if (!user) {
      throw unauthorized('账号不存在', 'user_not_found');
    }
    if (user.disabled_at) {
      throw forbidden('账号已被管理员禁用', 'account_disabled');
    }

    const version = payload.ver;
    if (typeof version === 'number' && version !== user.token_version) {
      throw unauthorized('登录状态已失效，请重新登录', 'session_revoked');
    }

    return toAuthUser(user);
  }

  getUser(id: string): AuthUser {
    return toAuthUser(this.requireUser(id));
  }

  listUsers(): UserPublic[] {
    const rows = this.db
      .prepare(`SELECT ${USER_COLUMNS} FROM users ORDER BY created_at ASC`)
      .all() as UserRow[];
    return rows.map(toPublic);
  }

  async createUser(input: CreateUserInput): Promise<UserPublic> {
    const existing = this.db.prepare('SELECT id FROM users WHERE username = ?').get(input.username);
    if (existing) {
      throw conflict('用户名已被占用', 'username_taken');
    }

    const now = new Date().toISOString();
    const id = randomUUID();
    const passwordHash = await hashPassword(input.password);
    this.db
      .prepare(
        'INSERT INTO users (id, username, display_name, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        id,
        input.username,
        input.displayName ?? input.username,
        passwordHash,
        input.role,
        now,
        now,
      );

    return toPublic(this.requireUser(id));
  }

  updateUser(actorId: string, id: string, patch: UpdateUserInput): UserPublic {
    const target = this.requireUser(id);
    const nextRole = patch.role ?? target.role;
    const wasDisabled = target.disabled_at !== null;
    const nextDisabled = patch.disabled ?? wasDisabled;

    if (target.role === 'admin' && nextRole !== 'admin' && this.adminCount() <= 1) {
      throw conflict('系统至少需要保留一名管理员', 'last_admin');
    }
    if (id === actorId && nextDisabled) {
      throw conflict('不能禁用当前登录的账号', 'self_disable');
    }

    const sensitiveChange = nextRole !== target.role || nextDisabled !== wasDisabled;
    const now = new Date().toISOString();

    const apply = this.db.transaction(() => {
      this.db
        .prepare(
          'UPDATE users SET display_name = ?, role = ?, disabled_at = ?, updated_at = ? WHERE id = ?',
        )
        .run(
          patch.displayName ?? target.display_name,
          nextRole,
          nextDisabled ? (target.disabled_at ?? now) : null,
          now,
          id,
        );
      if (sensitiveChange) {
        this.revokeSessions(id);
      }
    });
    apply();

    return toPublic(this.requireUser(id));
  }

  async resetPassword(id: string, password: string): Promise<void> {
    const passwordHash = await hashPassword(password);
    const now = new Date().toISOString();
    const apply = this.db.transaction(() => {
      this.db
        .prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
        .run(passwordHash, now, id);
      this.revokeSessions(id);
    });
    apply();
  }

  private async issueTokens(user: UserRow, context: AuthContext): Promise<TokenPair> {
    const accessToken = await new SignJWT({ ver: user.token_version, role: user.role })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setSubject(user.id)
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + this.accessTtlSec)
      .sign(this.secret);

    const refreshToken = randomBytes(32).toString('base64url');
    const now = Date.now();
    this.db
      .prepare(
        'INSERT INTO refresh_tokens (id, user_id, token_hash, created_at, expires_at, user_agent, ip) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        randomUUID(),
        user.id,
        sha256(refreshToken),
        new Date(now).toISOString(),
        new Date(now + this.refreshTtlSec * 1000).toISOString(),
        context.userAgent ?? null,
        context.ip ?? null,
      );

    return {
      accessToken,
      refreshToken,
      expiresIn: this.accessTtlSec,
      user: toPublic(user),
    };
  }

  private revokeSessions(userId: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE users SET token_version = token_version + 1, updated_at = ? WHERE id = ?')
      .run(now, userId);
    this.db
      .prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL')
      .run(now, userId);
  }

  private userCount(): number {
    return (this.db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number })
      .count;
  }

  private adminCount(): number {
    return (
      this.db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get() as {
        count: number;
      }
    ).count;
  }

  private allowRegistration(): boolean {
    const row = this.db
      .prepare("SELECT value FROM app_settings WHERE key = 'auth.allow_registration'")
      .get() as { value: string } | undefined;
    return row?.value === 'true';
  }

  private findByUsername(username: string): UserRow | undefined {
    return this.db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE username = ?`).get(username) as
      UserRow | undefined;
  }

  private findUser(id: string): UserRow | undefined {
    return this.db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`).get(id) as
      UserRow | undefined;
  }

  private requireUser(id: string): UserRow {
    const row = this.findUser(id);
    if (!row) {
      throw notFound('账号不存在', 'user_not_found');
    }
    return row;
  }
}
