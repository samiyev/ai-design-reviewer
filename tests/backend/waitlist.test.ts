import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import { createRequire } from 'node:module';
import type { Server } from 'http';

// ---------------------------------------------------------------------------
// Mock db modules — use vi.hoisted so mocks are available before vi.mock
// ---------------------------------------------------------------------------
const { mockIsDBConnected, mockFindOneAndUpdate } = vi.hoisted(() => ({
  mockIsDBConnected: vi.fn(),
  mockFindOneAndUpdate: vi.fn(),
}));

vi.mock('../../backend/src/db/connection', () => ({
  isDBConnected: mockIsDBConnected,
  connectDB: vi.fn(),
  disconnectDB: vi.fn(),
}));

vi.mock('../../backend/src/db/models', () => ({
  WaitlistEntry: {
    findOneAndUpdate: mockFindOneAndUpdate,
  },
}));

// ---------------------------------------------------------------------------
// Import after mocks are in place.
// Use createRequire to resolve express from the backend's node_modules.
// ---------------------------------------------------------------------------
const backendRequire = createRequire(new URL('../../backend/src/', import.meta.url));
const express = backendRequire('express') as typeof import('express');

import { waitlistRouter } from '../../backend/src/routes/waitlist';

// ---------------------------------------------------------------------------
// Set up a minimal Express app for testing
// ---------------------------------------------------------------------------
const app = express();
app.use(express.json());
app.use(waitlistRouter);

let server: Server;
let baseUrl: string;

beforeAll(() => {
  return new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3099;
      baseUrl = `http://localhost:${port}`;
      resolve();
    });
  });
});

afterAll(() => {
  return new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
});

beforeEach(() => {
  vi.clearAllMocks();
});

// ---------------------------------------------------------------------------
// Helper
// ---------------------------------------------------------------------------
async function postWaitlist(body: unknown) {
  return fetch(`${baseUrl}/waitlist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
describe('POST /waitlist', () => {
  // ---- Validation ----------------------------------------------------------

  describe('validation', () => {
    it('should return 400 when email is missing', async () => {
      mockIsDBConnected.mockReturnValue(false);
      const res = await postWaitlist({});
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body.error).toBe('Email is required');
    });

    it('should return 400 when email is null', async () => {
      mockIsDBConnected.mockReturnValue(false);
      const res = await postWaitlist({ email: null });
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body.error).toBe('Email is required');
    });

    it('should return 400 when email is a number (non-string)', async () => {
      mockIsDBConnected.mockReturnValue(false);
      const res = await postWaitlist({ email: 12345 });
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body.error).toBe('Email is required');
    });

    it('should return 400 when email is a boolean (non-string)', async () => {
      mockIsDBConnected.mockReturnValue(false);
      const res = await postWaitlist({ email: true });
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body.error).toBe('Email is required');
    });

    it('should return 400 when email is an empty string', async () => {
      mockIsDBConnected.mockReturnValue(false);
      const res = await postWaitlist({ email: '' });
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body.error).toBe('Email is required');
    });

    it('should return 400 for invalid email format (missing @)', async () => {
      mockIsDBConnected.mockReturnValue(false);
      const res = await postWaitlist({ email: 'notanemail' });
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body.error).toBe('Invalid email format');
    });

    it('should return 400 for invalid email format (missing domain)', async () => {
      mockIsDBConnected.mockReturnValue(false);
      const res = await postWaitlist({ email: 'user@' });
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body.error).toBe('Invalid email format');
    });

    it('should return 400 for invalid email format (missing TLD)', async () => {
      mockIsDBConnected.mockReturnValue(false);
      const res = await postWaitlist({ email: 'user@domain' });
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body.error).toBe('Invalid email format');
    });

    it('should return 400 for email with spaces', async () => {
      mockIsDBConnected.mockReturnValue(false);
      const res = await postWaitlist({ email: 'user @domain.com' });
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body.error).toBe('Invalid email format');
    });
  });

  // ---- Successful submission -----------------------------------------------

  describe('successful submission', () => {
    it('should return 200 with ok:true for a valid email', async () => {
      mockIsDBConnected.mockReturnValue(false);
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      const res = await postWaitlist({ email: 'user@example.com' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ ok: true });

      consoleSpy.mockRestore();
    });

    it('should trim whitespace from email', async () => {
      mockIsDBConnected.mockReturnValue(true);
      mockFindOneAndUpdate.mockResolvedValueOnce({});
      const res = await postWaitlist({ email: '  user@example.com  ' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ ok: true });
      expect(mockFindOneAndUpdate).toHaveBeenCalledWith(
        { email: 'user@example.com' },
        expect.objectContaining({ email: 'user@example.com' }),
        { upsert: true },
      );
    });

    it('should lowercase the email', async () => {
      mockIsDBConnected.mockReturnValue(true);
      mockFindOneAndUpdate.mockResolvedValueOnce({});
      const res = await postWaitlist({ email: 'User@EXAMPLE.Com' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ ok: true });
      expect(mockFindOneAndUpdate).toHaveBeenCalledWith(
        { email: 'user@example.com' },
        expect.objectContaining({ email: 'user@example.com' }),
        { upsert: true },
      );
    });

    it('should trim AND lowercase the email together', async () => {
      mockIsDBConnected.mockReturnValue(true);
      mockFindOneAndUpdate.mockResolvedValueOnce({});
      const res = await postWaitlist({ email: '  USER@Example.COM  ' });

      expect(res.status).toBe(200);
      expect(mockFindOneAndUpdate).toHaveBeenCalledWith(
        { email: 'user@example.com' },
        expect.objectContaining({ email: 'user@example.com' }),
        { upsert: true },
      );
    });
  });

  // ---- DB path (isDBConnected = true) --------------------------------------

  describe('when DB is connected', () => {
    it('should call WaitlistEntry.findOneAndUpdate with upsert', async () => {
      mockIsDBConnected.mockReturnValue(true);
      mockFindOneAndUpdate.mockResolvedValueOnce({});
      const res = await postWaitlist({ email: 'db-test@example.com' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ ok: true });
      expect(mockFindOneAndUpdate).toHaveBeenCalledTimes(1);
      expect(mockFindOneAndUpdate).toHaveBeenCalledWith(
        { email: 'db-test@example.com' },
        {
          email: 'db-test@example.com',
          $setOnInsert: { createdAt: expect.any(Date) },
        },
        { upsert: true },
      );
    });

    it('should handle duplicate email via upsert (no error)', async () => {
      mockIsDBConnected.mockReturnValue(true);
      // findOneAndUpdate with upsert returns the existing doc on duplicate
      mockFindOneAndUpdate.mockResolvedValueOnce({ email: 'dup@example.com' });

      const res = await postWaitlist({ email: 'dup@example.com' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ ok: true });
      expect(mockFindOneAndUpdate).toHaveBeenCalledTimes(1);
    });
  });

  // ---- In-memory fallback (isDBConnected = false) --------------------------

  describe('when DB is NOT connected (in-memory fallback)', () => {
    it('should store email in memory and return ok', async () => {
      mockIsDBConnected.mockReturnValue(false);
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      const res = await postWaitlist({ email: 'mem@example.com' });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toEqual({ ok: true });
      expect(mockFindOneAndUpdate).not.toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('[waitlist] stored in-memory: mem@example.com'),
      );

      consoleSpy.mockRestore();
    });

    it('should not call findOneAndUpdate', async () => {
      mockIsDBConnected.mockReturnValue(false);
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      await postWaitlist({ email: 'fallback@example.com' });

      expect(mockFindOneAndUpdate).not.toHaveBeenCalled();

      consoleSpy.mockRestore();
    });

    it('should handle duplicate email in memory (Set deduplication)', async () => {
      mockIsDBConnected.mockReturnValue(false);
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      const res1 = await postWaitlist({ email: 'repeat@example.com' });
      const res2 = await postWaitlist({ email: 'repeat@example.com' });

      expect(res1.status).toBe(200);
      expect(res2.status).toBe(200);
      expect((await res2.json()).ok).toBe(true);

      consoleSpy.mockRestore();
    });
  });

  // ---- Error handling (500) ------------------------------------------------

  describe('error handling', () => {
    it('should return 500 when DB throws an error', async () => {
      mockIsDBConnected.mockReturnValue(true);
      mockFindOneAndUpdate.mockRejectedValueOnce(new Error('Connection lost'));
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      const res = await postWaitlist({ email: 'error@example.com' });
      const body = await res.json();

      expect(res.status).toBe(500);
      expect(body.error).toBe('Failed to join waitlist. Please try again.');
      expect(consoleSpy).toHaveBeenCalledWith('[waitlist] Error storing email:', expect.any(Error));

      consoleSpy.mockRestore();
    });

    it('should return 500 when DB throws a non-Error', async () => {
      mockIsDBConnected.mockReturnValue(true);
      mockFindOneAndUpdate.mockRejectedValueOnce('string error');
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      const res = await postWaitlist({ email: 'error2@example.com' });
      const body = await res.json();

      expect(res.status).toBe(500);
      expect(body.error).toBe('Failed to join waitlist. Please try again.');

      consoleSpy.mockRestore();
    });
  });
});
