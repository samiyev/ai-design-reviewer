import { Router, Request, Response } from 'express';
import { randomBytes, createHash } from 'crypto';
import { User } from '../db/models';
import { isDBConnected } from '../db/connection';
import { authMiddleware, hashKey } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import {
  registerSchema,
  loginSchema,
  refreshTokenSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  resendVerificationSchema,
} from '../middleware/schemas';
import {
  hashPassword,
  verifyPassword,
  signAccessToken,
  signRefreshToken,
  verifyToken,
  generateApiKey,
} from '../services/jwt';
import { trackEvent } from '../services/analytics';
import { sendPasswordResetEmail, sendVerificationEmail, sendWelcomeEmail } from '../services/email';

export const authRouter = Router();

// ---------------------------------------------------------------------------
// POST /auth/register
// ---------------------------------------------------------------------------

authRouter.post(
  '/auth/register',
  validateBody(registerSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available. Registration requires MongoDB.' });
        return;
      }

      const { email, password, displayName } = req.body;

      // Check for existing user
      const existing = await User.findOne({ email: email.toLowerCase().trim() }).lean();
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      // Generate API key and hash password
      const apiKey = generateApiKey();
      const apiKeyHash = hashKey(apiKey);
      const passwordHashed = await hashPassword(password);

      // 7-day Pro trial for new users
      const trialEndsAt = new Date();
      trialEndsAt.setDate(trialEndsAt.getDate() + 7);

      // Email verification token (24h expiry)
      const verificationToken = randomBytes(24).toString('hex');
      const emailVerificationTokenHash = createHash('sha256')
        .update(verificationToken)
        .digest('hex');
      const emailVerificationExpiresAt = new Date();
      emailVerificationExpiresAt.setHours(emailVerificationExpiresAt.getHours() + 24);

      const user = await User.create({
        email: email.toLowerCase().trim(),
        passwordHash: passwordHashed,
        displayName: displayName || undefined,
        apiKeyHash,
        tier: 'pro', // trial tier
        trialEndsAt,
        isActive: true,
        emailVerified: false,
        emailVerificationTokenHash,
        emailVerificationExpiresAt,
      });

      const accessToken = signAccessToken(user._id.toString(), 'pro');
      const refreshToken = signRefreshToken(user._id.toString(), 'pro');

      trackEvent('user_registered', user._id.toString(), { tier: 'pro', trial: true });

      // Welcome email (fire-and-forget)
      sendWelcomeEmail(user.email!, user.displayName).catch((err) => {
        console.error('[auth/register] Welcome email failed:', err.message);
      });

      // Verification email (fire-and-forget)
      sendVerificationEmail(user.email!, verificationToken).catch((err) => {
        console.error('[auth/register] Verification email failed:', err.message);
      });

      res.status(201).json({
        user: {
          id: user._id.toString(),
          email: user.email,
          displayName: user.displayName,
          tier: user.tier,
          trialEndsAt: user.trialEndsAt,
        },
        apiKey, // Shown once — user must save it
        accessToken,
        refreshToken,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[auth/register]', message);
      res.status(500).json({ error: 'Registration failed.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /auth/login
// ---------------------------------------------------------------------------

authRouter.post(
  '/auth/login',
  validateBody(loginSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { email, password } = req.body;

      const user = await User.findOne({
        email: email.toLowerCase().trim(),
        isActive: true,
      });

      if (!user || !user.passwordHash) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      // Check account lockout
      if (user.lockUntil && user.lockUntil > new Date()) {
        const remainingMs = user.lockUntil.getTime() - Date.now();
        const remainingMin = Math.ceil(remainingMs / 60_000);
        res.status(423).json({
          error: `Account is temporarily locked. Try again in ${remainingMin} minute${remainingMin === 1 ? '' : 's'}.`,
        });
        return;
      }

      const valid = await verifyPassword(password, user.passwordHash);
      if (!valid) {
        // Increment failed attempts; lock after 5
        const attempts = (user.loginAttempts || 0) + 1;
        const update: Record<string, unknown> = { loginAttempts: attempts };
        if (attempts >= 5) {
          const lockUntil = new Date();
          lockUntil.setMinutes(lockUntil.getMinutes() + 15);
          update.lockUntil = lockUntil;
        }
        User.updateOne({ _id: user._id }, update).catch((err: unknown) => {
          console.error(
            '[auth] Failed to update login attempts:',
            err instanceof Error ? err.message : err,
          );
        });
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      // Successful login — reset lockout state
      if (user.loginAttempts > 0 || user.lockUntil) {
        User.updateOne({ _id: user._id }, { loginAttempts: 0, $unset: { lockUntil: 1 } }).catch(
          (err: unknown) => {
            console.error(
              '[auth] Failed to reset lockout:',
              err instanceof Error ? err.message : err,
            );
          },
        );
      }

      // Check if trial has expired → downgrade to free
      let tier = user.tier;
      if (
        tier === 'pro' &&
        user.trialEndsAt &&
        user.trialEndsAt < new Date() &&
        !user.lemonSqueezySubscriptionId
      ) {
        tier = 'free';
        await User.updateOne({ _id: user._id }, { tier: 'free' });
      }

      // Update last login timestamp (fire-and-forget)
      User.updateOne({ _id: user._id }, { lastLoginAt: new Date() }).catch((err: unknown) => {
        console.error(
          '[auth] Failed to update lastLoginAt:',
          err instanceof Error ? err.message : err,
        );
      });

      const accessToken = signAccessToken(user._id.toString(), tier);
      const refreshToken = signRefreshToken(user._id.toString(), tier);

      trackEvent('user_logged_in', user._id.toString(), { tier, trialExpired: tier !== user.tier });

      res.status(200).json({
        user: {
          id: user._id.toString(),
          email: user.email,
          displayName: user.displayName,
          tier,
          trialEndsAt: user.trialEndsAt,
          hasSubscription: !!user.lemonSqueezySubscriptionId,
        },
        accessToken,
        refreshToken,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[auth/login]', message);
      res.status(500).json({ error: 'Login failed.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /auth/refresh
// ---------------------------------------------------------------------------

authRouter.post(
  '/auth/refresh',
  validateBody(refreshTokenSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { refreshToken } = req.body;

      let payload;
      try {
        payload = verifyToken(refreshToken);
      } catch {
        res.status(401).json({ error: 'Invalid or expired refresh token.' });
        return;
      }

      if (payload.type !== 'refresh') {
        res.status(401).json({ error: 'Invalid token type.' });
        return;
      }

      // Look up user to get current tier and validate tokenVersion
      if (isDBConnected()) {
        const user = await User.findById(payload.userId).lean();
        if (!user || !user.isActive) {
          res.status(401).json({ error: 'User not found or deactivated.' });
          return;
        }
        // Reject if tokenVersion has been incremented (logout-all)
        if (
          payload.tokenVersion !== undefined &&
          payload.tokenVersion !== (user.tokenVersion ?? 0)
        ) {
          res.status(401).json({ error: 'Token has been revoked. Please log in again.' });
          return;
        }
        payload.tier = user.tier;
      }

      const accessToken = signAccessToken(payload.userId, payload.tier);

      res.status(200).json({ accessToken });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[auth/refresh]', message);
      res.status(500).json({ error: 'Token refresh failed.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /auth/forgot-password
// ---------------------------------------------------------------------------

authRouter.post(
  '/auth/forgot-password',
  validateBody(forgotPasswordSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { email } = req.body;

      // Always return 200 to prevent email enumeration
      const successMessage =
        'If an account with that email exists, a password reset link has been sent.';

      const user = await User.findOne({
        email: email.toLowerCase().trim(),
        isActive: true,
      });

      if (!user) {
        res.status(200).json({ message: successMessage });
        return;
      }

      // Generate reset token (48 hex chars) and store hash + expiry
      const resetToken = randomBytes(24).toString('hex');
      const resetTokenHash = createHash('sha256').update(resetToken).digest('hex');
      const resetTokenExpiresAt = new Date();
      resetTokenExpiresAt.setHours(resetTokenExpiresAt.getHours() + 1); // 1 hour

      await User.updateOne({ _id: user._id }, { resetTokenHash, resetTokenExpiresAt });

      // Send password reset email (fire-and-forget)
      sendPasswordResetEmail(user.email!, resetToken).catch((err) => {
        console.error('[auth/forgot-password] Email failed:', err.message);
      });

      trackEvent('password_reset_requested', user._id.toString());

      res.status(200).json({ message: successMessage });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[auth/forgot-password]', message);
      res.status(500).json({ error: 'Failed to process password reset request.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /auth/reset-password
// ---------------------------------------------------------------------------

authRouter.post(
  '/auth/reset-password',
  validateBody(resetPasswordSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { token, newPassword } = req.body;

      const tokenHash = createHash('sha256').update(token).digest('hex');

      const user = await User.findOne({
        resetTokenHash: tokenHash,
        resetTokenExpiresAt: { $gt: new Date() },
        isActive: true,
      });

      if (!user) {
        res.status(400).json({ error: 'Invalid or expired reset token.' });
        return;
      }

      const passwordHashed = await hashPassword(newPassword);

      await User.updateOne(
        { _id: user._id },
        {
          passwordHash: passwordHashed,
          resetTokenHash: null,
          resetTokenExpiresAt: null,
        },
      );

      trackEvent('password_reset_completed', user._id.toString());

      res
        .status(200)
        .json({ message: 'Password has been reset successfully. You can now log in.' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[auth/reset-password]', message);
      res.status(500).json({ error: 'Failed to reset password.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /auth/verify-email
// ---------------------------------------------------------------------------

authRouter.post(
  '/auth/verify-email',
  validateBody(verifyEmailSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { token } = req.body;

      const tokenHash = createHash('sha256').update(token).digest('hex');

      const user = await User.findOne({
        emailVerificationTokenHash: tokenHash,
        emailVerificationExpiresAt: { $gt: new Date() },
        isActive: true,
      });

      if (!user) {
        res.status(400).json({ error: 'Invalid or expired verification token.' });
        return;
      }

      if (user.emailVerified) {
        res.status(200).json({ message: 'Email is already verified.' });
        return;
      }

      await User.updateOne(
        { _id: user._id },
        {
          emailVerified: true,
          emailVerificationTokenHash: null,
          emailVerificationExpiresAt: null,
        },
      );

      trackEvent('email_verified', user._id.toString());

      res.status(200).json({ message: 'Email verified successfully.' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[auth/verify-email]', message);
      res.status(500).json({ error: 'Failed to verify email.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /auth/resend-verification
// ---------------------------------------------------------------------------

authRouter.post(
  '/auth/resend-verification',
  validateBody(resendVerificationSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { email } = req.body;

      // Always return 200 to prevent email enumeration
      const successMessage =
        'If an account with that email exists and is not yet verified, a verification email has been sent.';

      const user = await User.findOne({
        email: email.toLowerCase().trim(),
        isActive: true,
      });

      if (!user || user.emailVerified) {
        res.status(200).json({ message: successMessage });
        return;
      }

      // Generate new verification token (24h expiry)
      const verificationToken = randomBytes(24).toString('hex');
      const emailVerificationTokenHash = createHash('sha256')
        .update(verificationToken)
        .digest('hex');
      const emailVerificationExpiresAt = new Date();
      emailVerificationExpiresAt.setHours(emailVerificationExpiresAt.getHours() + 24);

      await User.updateOne(
        { _id: user._id },
        { emailVerificationTokenHash, emailVerificationExpiresAt },
      );

      sendVerificationEmail(user.email!, verificationToken).catch((err) => {
        console.error('[auth/resend-verification] Email failed:', err.message);
      });

      res.status(200).json({ message: successMessage });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[auth/resend-verification]', message);
      res.status(500).json({ error: 'Failed to resend verification email.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /auth/logout-all — Invalidate all existing tokens
// ---------------------------------------------------------------------------

authRouter.post(
  '/auth/logout-all',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      await User.updateOne({ _id: req.user!.id }, { $inc: { tokenVersion: 1 } });

      trackEvent('user_logged_out_all', req.user!.id);

      res.status(200).json({ message: 'All sessions have been invalidated. Please log in again.' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[auth/logout-all]', message);
      res.status(500).json({ error: 'Failed to invalidate sessions.' });
    }
  },
);
