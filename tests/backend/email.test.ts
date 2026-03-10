/**
 * Tests for the email notification service.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  sendEmail,
  sendPasswordResetEmail,
  sendTeamInviteEmail,
  sendWelcomeEmail,
} from '../../backend/src/services/email';

describe('Email Service', () => {
  let consoleSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleSpy.mockRestore();
  });

  describe('sendEmail', () => {
    it('should log email to console in dev mode', async () => {
      await sendEmail({
        to: 'user@example.com',
        subject: 'Test Subject',
        text: 'Test body',
      });

      expect(consoleSpy).toHaveBeenCalled();

      // Find the structured JSON log
      const jsonCall = consoleSpy.mock.calls.find((call) => {
        try {
          const parsed = JSON.parse(call[0]);
          return parsed._type === 'email';
        } catch {
          return false;
        }
      });

      expect(jsonCall).toBeDefined();
      const parsed = JSON.parse(jsonCall![0]);
      expect(parsed.to).toBe('user@example.com');
      expect(parsed.subject).toBe('Test Subject');
    });

    it('should log recipient and subject line', async () => {
      await sendEmail({
        to: 'test@example.com',
        subject: 'Hello',
        text: 'World',
      });

      const calls = consoleSpy.mock.calls.map((c) => c[0]);
      expect(calls.some((c) => c.includes('test@example.com'))).toBe(true);
      expect(calls.some((c) => c.includes('Hello'))).toBe(true);
    });
  });

  describe('sendPasswordResetEmail', () => {
    it('should include reset token in email body', async () => {
      await sendPasswordResetEmail('user@example.com', 'abc123token');

      const calls = consoleSpy.mock.calls.map((c) => c[0]);
      const bodyLog = calls.find((c) => c.includes('abc123token'));
      expect(bodyLog).toBeDefined();
    });

    it('should set correct subject', async () => {
      await sendPasswordResetEmail('user@example.com', 'token');

      const calls = consoleSpy.mock.calls.map((c) => c[0]);
      expect(calls.some((c) => c.includes('Password Reset'))).toBe(true);
    });
  });

  describe('sendTeamInviteEmail', () => {
    it('should include team name and inviter email', async () => {
      await sendTeamInviteEmail(
        'invitee@example.com',
        'Design Team',
        'admin@example.com',
        'invite-token-xyz',
      );

      const calls = consoleSpy.mock.calls.map((c) => c[0]);
      const allText = calls.join(' ');
      expect(allText).toContain('Design Team');
      expect(allText).toContain('admin@example.com');
      expect(allText).toContain('invite-token-xyz');
    });
  });

  describe('sendWelcomeEmail', () => {
    it('should include user name when provided', async () => {
      await sendWelcomeEmail('user@example.com', 'Alice');

      const calls = consoleSpy.mock.calls.map((c) => c[0]);
      const allText = calls.join(' ');
      expect(allText).toContain('Alice');
      expect(allText).toContain('Welcome');
    });

    it('should use "there" when name is not provided', async () => {
      await sendWelcomeEmail('user@example.com');

      const calls = consoleSpy.mock.calls.map((c) => c[0]);
      const allText = calls.join(' ');
      expect(allText).toContain('Hey there');
    });

    it('should mention Pro trial', async () => {
      await sendWelcomeEmail('user@example.com', 'Bob');

      const calls = consoleSpy.mock.calls.map((c) => c[0]);
      const allText = calls.join(' ');
      expect(allText).toContain('Pro trial');
    });
  });
});
