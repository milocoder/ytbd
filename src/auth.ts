import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type Database from 'better-sqlite3';
import type { AppConfig } from './config.js';

export const SESSION_COOKIE_NAME = 'ytbd_session';
const DEFAULT_SESSION_TTL_DAYS = 180;
const REFRESH_INTERVAL_MS = 12 * 60 * 60 * 1000; // Refresh sliding cookie at most every 12h
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 10;

interface SessionRow {
  token_hash: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.get('x-forwarded-proto');
  if (!proto) return false;
  return proto.split(',')[0]?.trim().toLowerCase() === 'https';
}

function buildCookieHeader(
  value: string,
  options: { maxAgeSeconds: number; secure: boolean },
): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(options.maxAgeSeconds))}`,
  ];
  if (options.secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export class AuthManager {
  readonly enabled: boolean;
  readonly requireUsername: boolean;
  readonly ttlSeconds: number;
  private readonly expectedPassword: string;
  private readonly expectedUsername: string;
  private readonly failedAttempts = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly db: Database.Database,
    config: AppConfig,
  ) {
    this.expectedPassword = (config.authPassword ?? '').trim();
    this.expectedUsername = (config.authUsername ?? '').trim();
    this.enabled = this.expectedPassword.length > 0;
    this.requireUsername = this.enabled && this.expectedUsername.length > 0;
    const days =
      typeof config.sessionTtlDays === 'number' &&
      Number.isInteger(config.sessionTtlDays) &&
      config.sessionTtlDays > 0
        ? config.sessionTtlDays
        : DEFAULT_SESSION_TTL_DAYS;
    this.ttlSeconds = days * 86400;
  }

  private getSessionToken(req: Request): string | null {
    const cookies = parseCookieHeader(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    return token && token.length >= 16 ? token : null;
  }

  private pruneExpired(): void {
    const nowIso = new Date().toISOString();
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso);
  }

  private isRateLimited(ip: string): boolean {
    const entry = this.failedAttempts.get(ip);
    if (!entry) return false;
    if (Date.now() > entry.resetAt) {
      this.failedAttempts.delete(ip);
      return false;
    }
    return entry.count >= RATE_LIMIT_MAX_ATTEMPTS;
  }

  private recordFailure(ip: string): void {
    const now = Date.now();
    const existing = this.failedAttempts.get(ip);
    if (!existing || now > existing.resetAt) {
      this.failedAttempts.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    } else {
      existing.count += 1;
    }
  }

  private clearFailures(ip: string): void {
    this.failedAttempts.delete(ip);
  }

  validateRequest(req: Request, res: Response): boolean {
    if (!this.enabled) return true;

    const token = this.getSessionToken(req);
    if (!token) return false;

    const tokenHash = hashToken(token);
    const row = this.db
      .prepare('SELECT token_hash, created_at, last_seen_at, expires_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as SessionRow | undefined;

    if (!row) return false;

    const nowMs = Date.now();
    const expiresMs = Date.parse(row.expires_at);
    if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
      this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      return false;
    }

    // Sliding renewal: extend session & refresh persistent cookie periodically
    const lastSeenMs = Date.parse(row.last_seen_at);
    if (!Number.isFinite(lastSeenMs) || nowMs - lastSeenMs >= REFRESH_INTERVAL_MS) {
      const nowIso = new Date(nowMs).toISOString();
      const nextExpiresIso = new Date(nowMs + this.ttlSeconds * 1000).toISOString();
      this.db
        .prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?')
        .run(nowIso, nextExpiresIso, tokenHash);
      res.setHeader(
        'Set-Cookie',
        buildCookieHeader(token, {
          maxAgeSeconds: this.ttlSeconds,
          secure: isSecureRequest(req),
        }),
      );
    }

    return true;
  }

  handleStatus = (req: Request, res: Response): void => {
    const authenticated = this.validateRequest(req, res);
    res.json({
      enabled: this.enabled,
      authenticated,
      requireUsername: this.requireUsername,
    });
  };

  handleLogin = (req: Request, res: Response): void => {
    if (!this.enabled) {
      res.json({ authenticated: true, enabled: false });
      return;
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (this.isRateLimited(clientIp)) {
      res.status(429).json({
        error: 'Too many failed sign-in attempts. Please wait a few minutes and try again.',
      });
      return;
    }

    const body = req.body ?? {};
    const password = typeof body.password === 'string' ? body.password : '';
    const username = typeof body.username === 'string' ? body.username.trim() : '';

    const passwordMatches = password.length > 0 && safeEqual(password, this.expectedPassword);
    const usernameMatches =
      !this.requireUsername ||
      (username.length > 0 && safeEqual(username.toLowerCase(), this.expectedUsername.toLowerCase()));

    if (!passwordMatches || !usernameMatches) {
      this.recordFailure(clientIp);
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    this.clearFailures(clientIp);
    this.pruneExpired();

    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashToken(token);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresIso = new Date(nowMs + this.ttlSeconds * 1000).toISOString();
    const userAgent = String(req.get('user-agent') ?? '').slice(0, 200);

    this.db
      .prepare(
        `
        INSERT INTO sessions (token_hash, created_at, last_seen_at, expires_at, user_agent)
        VALUES (?, ?, ?, ?, ?)
        `,
      )
      .run(tokenHash, nowIso, nowIso, expiresIso, userAgent);

    res.setHeader(
      'Set-Cookie',
      buildCookieHeader(token, {
        maxAgeSeconds: this.ttlSeconds,
        secure: isSecureRequest(req),
      }),
    );

    res.json({
      authenticated: true,
      enabled: true,
      expiresAt: expiresIso,
    });
  };

  handleLogout = (req: Request, res: Response): void => {
    const token = this.getSessionToken(req);
    if (token) {
      this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
    }
    this.pruneExpired();
    res.setHeader(
      'Set-Cookie',
      buildCookieHeader('', {
        maxAgeSeconds: 0,
        secure: isSecureRequest(req),
      }),
    );
    res.json({ authenticated: false, enabled: this.enabled });
  };

  requireAuth = (req: Request, res: Response, next: NextFunction): void => {
    if (!this.enabled) {
      next();
      return;
    }
    if (this.validateRequest(req, res)) {
      next();
      return;
    }
    res.status(401).json({ error: 'Authentication required.' });
  };
}
