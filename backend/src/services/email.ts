// ---------------------------------------------------------------------------
// Email notification service
// ---------------------------------------------------------------------------
// MVP: logs emails to stdout. Replace `send()` with SendGrid/Resend/SES
// in production by setting EMAIL_PROVIDER env var.

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

// ---------------------------------------------------------------------------
// Send implementation (swap per provider)
// ---------------------------------------------------------------------------

async function sendConsole(msg: EmailMessage): Promise<void> {
  console.log(
    JSON.stringify({
      _type: 'email',
      to: msg.to,
      subject: msg.subject,
      timestamp: new Date().toISOString(),
    }),
  );
  console.log(`[email] To: ${msg.to} | Subject: ${msg.subject}`);
  console.log(`[email] Body:\n${msg.text}`);
}

/**
 * Send an email. In dev/test mode, logs to stdout.
 * In production, configure EMAIL_PROVIDER=sendgrid|resend.
 */
export async function sendEmail(msg: EmailMessage): Promise<void> {
  const provider = process.env.EMAIL_PROVIDER;

  if (!provider || provider === 'console') {
    return sendConsole(msg);
  }

  // Future: add SendGrid/Resend here
  // if (provider === 'sendgrid') { ... }
  // if (provider === 'resend') { ... }

  console.warn(`[email] Unknown EMAIL_PROVIDER "${provider}", falling back to console`);
  return sendConsole(msg);
}

// ---------------------------------------------------------------------------
// Email templates
// ---------------------------------------------------------------------------

const APP_NAME = 'AI Design Reviewer';
const APP_URL = process.env.APP_URL ?? 'http://localhost:3000';

export async function sendPasswordResetEmail(to: string, resetToken: string): Promise<void> {
  const resetUrl = `${APP_URL}/reset-password?token=${resetToken}`;

  await sendEmail({
    to,
    subject: `${APP_NAME} — Password Reset`,
    text: [
      `You requested a password reset for your ${APP_NAME} account.`,
      '',
      `Click the link below to reset your password (expires in 1 hour):`,
      resetUrl,
      '',
      `If you didn't request this, you can safely ignore this email.`,
    ].join('\n'),
    html: `
      <p>You requested a password reset for your <strong>${APP_NAME}</strong> account.</p>
      <p><a href="${resetUrl}" style="display:inline-block;padding:12px 24px;background:#4f46e5;color:#fff;border-radius:6px;text-decoration:none;font-weight:600">Reset Password</a></p>
      <p style="color:#666;font-size:14px">This link expires in 1 hour. If you didn't request this, you can safely ignore this email.</p>
    `.trim(),
  });
}

export async function sendTeamInviteEmail(
  to: string,
  teamName: string,
  inviterEmail: string,
  inviteToken: string,
): Promise<void> {
  const acceptUrl = `${APP_URL}/teams/accept?token=${inviteToken}`;

  await sendEmail({
    to,
    subject: `${APP_NAME} — You're invited to join "${teamName}"`,
    text: [
      `${inviterEmail} invited you to join the team "${teamName}" on ${APP_NAME}.`,
      '',
      `Click the link below to accept (expires in 7 days):`,
      acceptUrl,
      '',
      `If you don't have an account yet, you'll be prompted to create one first.`,
    ].join('\n'),
    html: `
      <p><strong>${inviterEmail}</strong> invited you to join the team <strong>"${teamName}"</strong> on ${APP_NAME}.</p>
      <p><a href="${acceptUrl}" style="display:inline-block;padding:12px 24px;background:#4f46e5;color:#fff;border-radius:6px;text-decoration:none;font-weight:600">Accept Invite</a></p>
      <p style="color:#666;font-size:14px">This link expires in 7 days. If you don't have an account yet, you'll be prompted to create one first.</p>
    `.trim(),
  });
}

export async function sendVerificationEmail(to: string, verificationToken: string): Promise<void> {
  const verifyUrl = `${APP_URL}/verify-email?token=${verificationToken}`;

  await sendEmail({
    to,
    subject: `${APP_NAME} — Verify your email`,
    text: [
      `Welcome to ${APP_NAME}!`,
      '',
      `Please verify your email address by clicking the link below (expires in 24 hours):`,
      verifyUrl,
      '',
      `If you didn't create an account, you can safely ignore this email.`,
    ].join('\n'),
    html: `
      <p>Welcome to <strong>${APP_NAME}</strong>!</p>
      <p>Please verify your email address:</p>
      <p><a href="${verifyUrl}" style="display:inline-block;padding:12px 24px;background:#4f46e5;color:#fff;border-radius:6px;text-decoration:none;font-weight:600">Verify Email</a></p>
      <p style="color:#666;font-size:14px">This link expires in 24 hours. If you didn't create an account, you can safely ignore this email.</p>
    `.trim(),
  });
}

export async function sendWelcomeEmail(to: string, displayName?: string): Promise<void> {
  const name = displayName || 'there';

  await sendEmail({
    to,
    subject: `Welcome to ${APP_NAME}!`,
    text: [
      `Hey ${name}, welcome to ${APP_NAME}! 🎉`,
      '',
      `Your 7-day Pro trial is now active. Here's what you can do:`,
      `• Analyze designs across all 8 categories`,
      `• Get canvas annotations highlighting issues`,
      `• Export review reports as Markdown`,
      '',
      `Get started: install the Figma plugin and paste your API key in Settings.`,
      '',
      `Questions? Reply to this email — we'd love to help.`,
    ].join('\n'),
  });
}
