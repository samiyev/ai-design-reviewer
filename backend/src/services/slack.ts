// ---------------------------------------------------------------------------
// Slack webhook notification service
// ---------------------------------------------------------------------------
// Sends review summaries to user-configured Slack webhook URLs.
// Fire-and-forget — errors are logged but never block the review response.

interface SlackReviewPayload {
  frameName: string;
  overallScore: number;
  issueCount: number;
  categories: string[];
  summary?: string;
  reviewUrl?: string;
}

const SCORE_EMOJI: Record<string, string> = {
  excellent: ':white_check_mark:',
  good: ':large_blue_circle:',
  needs_work: ':warning:',
  poor: ':red_circle:',
  critical: ':rotating_light:',
};

function scoreLevel(score: number): string {
  if (score >= 90) return 'excellent';
  if (score >= 75) return 'good';
  if (score >= 60) return 'needs_work';
  if (score >= 40) return 'poor';
  return 'critical';
}

function buildSlackBlocks(payload: SlackReviewPayload) {
  const level = scoreLevel(payload.overallScore);
  const emoji = SCORE_EMOJI[level] ?? ':bar_chart:';

  return {
    blocks: [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: `${emoji} Design Review: ${payload.frameName}`,
          emoji: true,
        },
      },
      {
        type: 'section',
        fields: [
          { type: 'mrkdwn', text: `*Score:* ${payload.overallScore}/100` },
          { type: 'mrkdwn', text: `*Issues:* ${payload.issueCount}` },
          { type: 'mrkdwn', text: `*Categories:* ${payload.categories.join(', ')}` },
          { type: 'mrkdwn', text: `*Rating:* ${level.replace('_', ' ')}` },
        ],
      },
      ...(payload.summary
        ? [
            {
              type: 'section',
              text: { type: 'mrkdwn', text: `> ${payload.summary}` },
            },
          ]
        : []),
      {
        type: 'context',
        elements: [
          {
            type: 'mrkdwn',
            text: '_Sent by AI Design Reviewer_',
          },
        ],
      },
    ],
  };
}

/**
 * Send a review notification to a Slack webhook.
 * Fire-and-forget — catches all errors internally.
 */
export async function notifySlack(
  webhookUrl: string,
  payload: SlackReviewPayload,
): Promise<boolean> {
  try {
    const body = buildSlackBlocks(payload);
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      console.error(`[slack] Webhook failed: ${response.status} ${response.statusText}`);
      return false;
    }

    return true;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error(`[slack] Webhook error: ${message}`);
    return false;
  }
}
