// ---------------------------------------------------------------------------
// Notification scheduler
// ---------------------------------------------------------------------------
// These functions are designed to be called by a cron job or background worker.
// In production, use node-cron, AWS EventBridge, or a dedicated worker process.

import { isDBConnected } from '../db/connection';
import { User, Review } from '../db/models';
import { sendEmail } from './email';

const APP_NAME = 'AI Design Reviewer';

/**
 * Send weekly digest emails to users who have opted in.
 * Call this from a weekly cron job (e.g., every Monday at 9am).
 */
export async function sendWeeklyDigests(): Promise<{ sent: number; skipped: number }> {
  if (!isDBConnected()) return { sent: 0, skipped: 0 };

  const users = await User.find({
    isActive: true,
    'notificationPreferences.emailWeeklyDigest': { $ne: false },
  })
    .select('_id email displayName')
    .lean();

  let sent = 0;
  let skipped = 0;

  const oneWeekAgo = new Date();
  oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);

  for (const user of users) {
    const recentReviews = await Review.find({
      userId: user._id,
      createdAt: { $gte: oneWeekAgo },
    })
      .select('frameName overallScore createdAt')
      .lean();

    if (recentReviews.length === 0) {
      skipped++;
      continue;
    }

    const avgScore =
      recentReviews.reduce((sum, r) => sum + (r.overallScore ?? 0), 0) / recentReviews.length;
    const roundedAvg = Math.round(avgScore);
    const name = user.displayName || 'there';

    const reviewLines = recentReviews
      .slice(0, 5)
      .map((r) => `• ${r.frameName ?? 'Untitled'} — score ${r.overallScore ?? '?'}/100`)
      .join('\n');

    try {
      await sendEmail({
        to: user.email!,
        subject: `${APP_NAME} — Your weekly design review digest`,
        text: [
          `Hey ${name}, here's your weekly digest from ${APP_NAME}:`,
          '',
          `Reviews this week: ${recentReviews.length}`,
          `Average score: ${roundedAvg}/100`,
          '',
          reviewLines,
          recentReviews.length > 5 ? `... and ${recentReviews.length - 5} more` : '',
          '',
          `Keep improving your designs!`,
        ]
          .filter(Boolean)
          .join('\n'),
        html: `
          <p>Hey <strong>${name}</strong>, here's your weekly digest from ${APP_NAME}:</p>
          <table style="border-collapse:collapse;margin:16px 0">
            <tr><td style="padding:4px 12px;color:#666">Reviews this week</td><td style="padding:4px 12px;font-weight:600">${recentReviews.length}</td></tr>
            <tr><td style="padding:4px 12px;color:#666">Average score</td><td style="padding:4px 12px;font-weight:600">${roundedAvg}/100</td></tr>
          </table>
          <p style="color:#666;font-size:14px">Keep improving your designs!</p>
        `.trim(),
      });
      sent++;
    } catch (err) {
      console.error(
        `[scheduler/weekly-digest] Failed for ${user.email}:`,
        err instanceof Error ? err.message : err,
      );
      skipped++;
    }
  }

  return { sent, skipped };
}

/**
 * Notify a user that their analysis is complete.
 * Call this after a successful analysis if user has opted in.
 */
export async function sendAnalysisCompleteNotification(
  userId: string,
  reviewSummary: { frameName: string; overallScore: number; issuesCount: number },
): Promise<boolean> {
  if (!isDBConnected()) return false;

  const user = await User.findById(userId)
    .select('email displayName notificationPreferences')
    .lean();

  if (!user) return false;

  // Check opt-in preference (default true)
  const prefs = user.notificationPreferences;
  if (prefs && prefs.emailOnAnalysisComplete === false) return false;

  const name = user.displayName || 'there';
  const scoreEmoji =
    reviewSummary.overallScore >= 80 ? '🟢' : reviewSummary.overallScore >= 60 ? '🟡' : '🔴';

  try {
    await sendEmail({
      to: user.email!,
      subject: `${APP_NAME} — Analysis complete: ${reviewSummary.frameName} (${reviewSummary.overallScore}/100)`,
      text: [
        `Hey ${name}, your design analysis is complete!`,
        '',
        `Frame: ${reviewSummary.frameName}`,
        `Score: ${reviewSummary.overallScore}/100`,
        `Issues found: ${reviewSummary.issuesCount}`,
        '',
        `Open the Figma plugin to see full results and suggestions.`,
      ].join('\n'),
      html: `
        <p>Hey <strong>${name}</strong>, your design analysis is complete!</p>
        <table style="border-collapse:collapse;margin:16px 0">
          <tr><td style="padding:4px 12px;color:#666">Frame</td><td style="padding:4px 12px;font-weight:600">${reviewSummary.frameName}</td></tr>
          <tr><td style="padding:4px 12px;color:#666">Score</td><td style="padding:4px 12px;font-weight:600">${scoreEmoji} ${reviewSummary.overallScore}/100</td></tr>
          <tr><td style="padding:4px 12px;color:#666">Issues</td><td style="padding:4px 12px;font-weight:600">${reviewSummary.issuesCount}</td></tr>
        </table>
        <p style="color:#666;font-size:14px">Open the Figma plugin to see full results and suggestions.</p>
      `.trim(),
    });
    return true;
  } catch (err) {
    console.error(
      `[scheduler/analysis-complete] Failed for ${user.email}:`,
      err instanceof Error ? err.message : err,
    );
    return false;
  }
}

/**
 * Send security alert (e.g., suspicious login, lockout triggered).
 */
export async function sendSecurityAlert(
  userId: string,
  alertType: string,
  details: Record<string, unknown> = {},
): Promise<boolean> {
  if (!isDBConnected()) return false;

  const user = await User.findById(userId)
    .select('email displayName notificationPreferences')
    .lean();

  if (!user) return false;

  const prefs = user.notificationPreferences;
  if (prefs && prefs.emailSecurityAlerts === false) return false;

  const name = user.displayName || 'there';

  const alertMessages: Record<string, { subject: string; text: string }> = {
    account_lockout: {
      subject: `${APP_NAME} — Account temporarily locked`,
      text: [
        `Hey ${name}, your account has been temporarily locked due to too many failed login attempts.`,
        '',
        `IP address: ${details.ip ?? 'unknown'}`,
        `Time: ${new Date().toISOString()}`,
        '',
        `The lock will expire in 15 minutes. If this wasn't you, please change your password immediately.`,
      ].join('\n'),
    },
    password_changed: {
      subject: `${APP_NAME} — Password changed`,
      text: [
        `Hey ${name}, your password was just changed.`,
        '',
        `Time: ${new Date().toISOString()}`,
        '',
        `If this wasn't you, contact support immediately.`,
      ].join('\n'),
    },
    api_key_rotated: {
      subject: `${APP_NAME} — API key rotated`,
      text: [
        `Hey ${name}, your API key was rotated.`,
        '',
        `Time: ${new Date().toISOString()}`,
        '',
        `Update your Figma plugin settings with the new key. If this wasn't you, contact support.`,
      ].join('\n'),
    },
  };

  const alert = alertMessages[alertType] ?? {
    subject: `${APP_NAME} — Security alert: ${alertType}`,
    text: [
      `Hey ${name}, a security event was detected on your account.`,
      '',
      `Event: ${alertType}`,
      `Time: ${new Date().toISOString()}`,
      details.ip ? `IP: ${details.ip}` : '',
      '',
      `If this wasn't you, please change your password and contact support.`,
    ]
      .filter(Boolean)
      .join('\n'),
  };

  try {
    await sendEmail({
      to: user.email!,
      subject: alert.subject,
      text: alert.text,
    });
    return true;
  } catch (err) {
    console.error(
      `[scheduler/security-alert] Failed for ${user.email}:`,
      err instanceof Error ? err.message : err,
    );
    return false;
  }
}
