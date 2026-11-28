import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import type { StaffUser, UserRole } from '../../src/types/lending';
import type { CsvStorageEngine } from './csvEngine';

export interface SessionPayload {
  token: string;
  user: StaffUser;
  createdAt: number;
  lastActivityAt: number;
  expiresAt: number;
}

export interface AuthenticatedRequest extends Request {
  session?: SessionPayload;
}

const SCRYPT_KEY_LENGTH = 64;

export function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LENGTH).toString('hex');
  return { salt, hash: derived };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  if (!password || !salt || !expectedHash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LENGTH);
    const expectedBuf = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

export function toPublicStaffUser(row: Record<string, string>): StaffUser {
  return {
    userId: row.userId,
    username: row.username,
    fullName: row.fullName,
    email: row.email,
    role: (row.role === 'Admin' ? 'Admin' : 'Loan Officer') as UserRole,
    branchName: row.branchName,
    status: row.status === 'Disabled' ? 'Disabled' : 'Active',
    createdAt: row.createdAt,
    lastLoginAt: row.lastLoginAt,
  };
}

export class AuthService {
  private readonly sessions = new Map<string, SessionPayload>();
  private readonly signingSecret = crypto.randomBytes(32);

  constructor(
    private readonly csv: CsvStorageEngine,
    private readonly getSessionTtlMinutes: () => number,
  ) {}

  public isEnvPasscodeConfigured(): boolean {
    return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
  }

  public hasAnyAdminUser(): boolean {
    const users = this.csv.readTable('users');
    return users.some((u) => u.role === 'Admin' && u.passwordHash && u.passwordSalt);
  }

  public needsFirstRunSetup(): boolean {
    return !this.isEnvPasscodeConfigured() && !this.hasAnyAdminUser();
  }

  public async bootstrapAdmin(params: {
    username: string;
    fullName: string;
    email: string;
    password: string;
    branchName?: string;
  }): Promise<{ user: StaffUser; token: string; expiresAt: number }> {
    if (!this.needsFirstRunSetup()) {
      throw new Error('Administrator account has already been configured.');
    }

    const username = params.username.trim().toLowerCase();
    const fullName = params.fullName.trim();
    const email = params.email.trim().toLowerCase();
    const password = params.password;

    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      throw new Error('Username must be 3–32 characters using letters, numbers, dots, underscores, or hyphens.');
    }
    if (fullName.length < 2) {
      throw new Error('Please enter the administrator full name.');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Please enter a valid work email address.');
    }
    if (password.length < 8) {
      throw new Error('Password must be at least 8 characters long.');
    }

    const { salt, hash } = hashPassword(password);
    const now = new Date().toISOString();
    const userId = this.csv.generateNextId('users', 'userId', 'USR-', 4);

    const record = {
      userId,
      username,
      fullName,
      email,
      role: 'Admin',
      branchName: params.branchName?.trim() || 'Head Office - Mumbai',
      status: 'Active',
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: now,
      lastLoginAt: now,
    };

    await this.csv.appendRow('users', record);
    const user = toPublicStaffUser(record);
    const session = this.createSession(user);
    return { user, token: session.token, expiresAt: session.expiresAt };
  }

  public async login(usernameInput: string, password: string): Promise<{ user: StaffUser; token: string; expiresAt: number }> {
    const username = usernameInput.trim().toLowerCase();
    if (!username || !password) {
      throw new Error('Username and password are required.');
    }

    const users = this.csv.readTable('users');
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();

    // Server-side ADMIN_PASSCODE override if configured in environment
    if (envPasscode && (username === 'admin' || username === 'administrator')) {
      const a = Buffer.from(password);
      const b = Buffer.from(envPasscode);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        const existingAdmin = users.find((u) => u.username.toLowerCase() === 'admin');
        const now = new Date().toISOString();
        let adminUser: StaffUser;
        if (existingAdmin) {
          await this.csv.updateWhere(
            'users',
            (r) => r.userId === existingAdmin.userId,
            (r) => ({ ...r, lastLoginAt: now }),
          );
          adminUser = toPublicStaffUser({ ...existingAdmin, lastLoginAt: now });
        } else {
          adminUser = {
            userId: 'USR-0000',
            username: 'admin',
            fullName: 'System Administrator',
            email: 'admin@meridianlending.local',
            role: 'Admin',
            branchName: 'Head Office',
            status: 'Active',
            createdAt: now,
            lastLoginAt: now,
          };
        }
        const session = this.createSession(adminUser);
        return { user: adminUser, token: session.token, expiresAt: session.expiresAt };
      }
    }

    const found = users.find(
      (u) => u.username.toLowerCase() === username || u.email.toLowerCase() === username,
    );

    if (!found) {
      throw new Error('Invalid username or password.');
    }
    if (found.status === 'Disabled') {
      throw new Error('This account has been disabled by an administrator.');
    }
    if (!verifyPassword(password, found.passwordSalt, found.passwordHash)) {
      throw new Error('Invalid username or password.');
    }

    const now = new Date().toISOString();
    await this.csv.updateWhere(
      'users',
      (r) => r.userId === found.userId,
      (r) => ({ ...r, lastLoginAt: now }),
    );

    const user = toPublicStaffUser({ ...found, lastLoginAt: now });
    const session = this.createSession(user);
    return { user, token: session.token, expiresAt: session.expiresAt };
  }

  private createSession(user: StaffUser): SessionPayload {
    this.pruneExpiredSessions();
    const rawId = crypto.randomBytes(24).toString('hex');
    const sig = crypto
      .createHmac('sha256', this.signingSecret)
      .update(`${rawId}:${user.userId}`)
      .digest('hex')
      .slice(0, 24);
    const token = `${rawId}.${sig}`;
    const now = Date.now();
    const ttlMs = Math.max(5, this.getSessionTtlMinutes()) * 60 * 1000;
    const payload: SessionPayload = {
      token,
      user,
      createdAt: now,
      lastActivityAt: now,
      expiresAt: now + ttlMs,
    };
    this.sessions.set(token, payload);
    return payload;
  }

  public validateToken(token: string | undefined): SessionPayload | null {
    if (!token) return null;
    const session = this.sessions.get(token);
    if (!session) return null;
    const now = Date.now();
    if (now > session.expiresAt) {
      this.sessions.delete(token);
      return null;
    }

    // Refresh sliding TTL and sync user status/role from CSV
    const users = this.csv.readTable('users');
    const latest = users.find((u) => u.userId === session.user.userId);
    if (latest) {
      if (latest.status === 'Disabled') {
        this.sessions.delete(token);
        return null;
      }
      session.user = toPublicStaffUser(latest);
    }

    const ttlMs = Math.max(5, this.getSessionTtlMinutes()) * 60 * 1000;
    session.lastActivityAt = now;
    session.expiresAt = now + ttlMs;
    return session;
  }

  public revokeToken(token: string | undefined): void {
    if (token) {
      this.sessions.delete(token);
    }
  }

  public revokeUserSessions(userId: string): void {
    for (const [token, session] of this.sessions.entries()) {
      if (session.user.userId === userId) {
        this.sessions.delete(token);
      }
    }
  }

  private pruneExpiredSessions(): void {
    const now = Date.now();
    for (const [token, session] of this.sessions.entries()) {
      if (now > session.expiresAt) {
        this.sessions.delete(token);
      }
    }
  }

  public requireAuth = (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
    const session = this.validateToken(token);
    if (!session) {
      res.status(401).json({ error: 'Authentication required. Please sign in again.' });
      return;
    }
    req.session = session;
    next();
  };

  public requireAdmin = (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.session || req.session.user.role !== 'Admin') {
      res.status(403).json({ error: 'Administrator privileges are required for this action.' });
      return;
    }
    next();
  };
}
