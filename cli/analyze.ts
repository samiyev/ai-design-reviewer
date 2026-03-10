#!/usr/bin/env node
// ---------------------------------------------------------------------------
// AI Design Reviewer CLI — CI/CD integration
// ---------------------------------------------------------------------------
// Usage:
//   npx tsx cli/analyze.ts --screenshot ./frame.png --api-key KEY
//   npx tsx cli/analyze.ts --screenshot ./frame.png --api-key KEY --threshold 70
//   npx tsx cli/analyze.ts --screenshot ./frame.png --api-key KEY --format json
//
// Environment variables (alternative to flags):
//   ADR_API_KEY       — API key for authentication
//   ADR_API_URL       — Backend URL (default: http://localhost:3001/api/v1)
//   ADR_THRESHOLD     — Minimum score to pass (default: 0, i.e. always pass)
//
// Exit codes:
//   0 — Analysis passed (score >= threshold)
//   1 — Analysis failed (score < threshold)
//   2 — Error (network, auth, validation)

import * as fs from 'fs';
import * as path from 'path';

// ---------------------------------------------------------------------------
// Argument parsing
// ---------------------------------------------------------------------------

interface CLIArgs {
  screenshot: string;
  apiKey: string;
  apiUrl: string;
  threshold: number;
  categories: string[];
  format: 'text' | 'json';
  language?: string;
  industry?: string;
  severityThreshold?: string;
}

function printUsage(): void {
  console.log(`
AI Design Reviewer CLI

Usage:
  npx tsx cli/analyze.ts [options]

Options:
  --screenshot <path>      Path to PNG screenshot (required)
  --api-key <key>          API key (or set ADR_API_KEY env var)
  --api-url <url>          Backend URL (default: http://localhost:3001/api/v1)
  --threshold <score>      Minimum overall score to pass (0-100, default: 0)
  --categories <list>      Comma-separated categories (default: all)
  --format <text|json>     Output format (default: text)
  --language <code>        Feedback language (en, ru, es, de, fr, pt, ja, ko, zh)
  --industry <type>        Industry context (general, saas, ecommerce, mobile, fintech, healthcare)
  --severity <level>       Severity filter (ALL, WARNING_UP, CRITICAL_ONLY)
  --help                   Show this help message
  `);
}

function parseArgs(argv: string[]): CLIArgs | null {
  const args = argv.slice(2);

  if (args.includes('--help') || args.includes('-h')) {
    printUsage();
    return null;
  }

  const get = (flag: string): string | undefined => {
    const idx = args.indexOf(flag);
    return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : undefined;
  };

  const screenshot = get('--screenshot');
  if (!screenshot) {
    console.error('Error: --screenshot <path> is required');
    printUsage();
    process.exit(2);
  }

  const apiKey = get('--api-key') ?? process.env.ADR_API_KEY;
  if (!apiKey) {
    console.error('Error: --api-key <key> or ADR_API_KEY env var is required');
    process.exit(2);
  }

  return {
    screenshot,
    apiKey,
    apiUrl: get('--api-url') ?? process.env.ADR_API_URL ?? 'http://localhost:3001/api/v1',
    threshold: parseInt(get('--threshold') ?? process.env.ADR_THRESHOLD ?? '0', 10),
    categories:
      get('--categories')
        ?.split(',')
        .map((c) => c.trim().toUpperCase()) ?? [],
    format: (get('--format') as 'text' | 'json') ?? 'text',
    language: get('--language'),
    industry: get('--industry'),
    severityThreshold: get('--severity'),
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const args = parseArgs(process.argv);
  if (!args) return; // --help was shown

  // Read screenshot
  const screenshotPath = path.resolve(args.screenshot);
  if (!fs.existsSync(screenshotPath)) {
    console.error(`Error: Screenshot not found: ${screenshotPath}`);
    process.exit(2);
  }

  const ext = path.extname(screenshotPath).toLowerCase();
  if (ext !== '.png' && ext !== '.jpg' && ext !== '.jpeg') {
    console.error('Error: Screenshot must be a PNG or JPEG file');
    process.exit(2);
  }

  const screenshotBuffer = fs.readFileSync(screenshotPath);
  const screenshotBase64 = screenshotBuffer.toString('base64');

  // Build minimal scene graph (CLI doesn't have Figma API access)
  const sceneGraph = {
    root: {
      id: 'cli-frame',
      name: path.basename(screenshotPath, ext),
      type: 'FRAME',
      children: [],
    },
    metadata: {
      totalNodes: 1,
      maxDepth: 1,
      source: 'cli',
    },
  };

  // Build request body
  const body: Record<string, unknown> = {
    sceneGraph,
    screenshot: screenshotBase64,
    frameMeta: {
      id: 'cli-frame',
      name: path.basename(screenshotPath, ext),
      width: 0,
      height: 0,
      childCount: 0,
    },
  };

  if (args.categories.length > 0) body.categories = args.categories;
  if (args.language) body.language = args.language;
  if (args.industry) body.industry = args.industry;
  if (args.severityThreshold) body.severityThreshold = args.severityThreshold;

  // Call API
  const url = `${args.apiUrl}/analyze`;

  if (args.format === 'text') {
    console.log(`\nAnalyzing: ${path.basename(screenshotPath)}`);
    console.log(`Endpoint:  ${url}`);
    console.log(`Threshold: ${args.threshold}/100\n`);
  }

  let response: globalThis.Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': args.apiKey,
      },
      body: JSON.stringify(body),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    console.error(`Error: Failed to connect to API: ${msg}`);
    process.exit(2);
  }

  if (!response.ok) {
    const errorBody = await response.text();
    console.error(`Error: API returned ${response.status}`);
    console.error(errorBody);
    process.exit(2);
  }

  const result = (await response.json()) as Record<string, unknown>;

  // Output
  if (args.format === 'json') {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const score = result.overallScore as number;
    const issues = result.issues as Array<Record<string, unknown>>;
    const summary = result.summary as string;

    const scoreEmoji = score >= 90 ? '✅' : score >= 75 ? '🔵' : score >= 60 ? '⚠️' : '🔴';

    console.log(`${scoreEmoji} Overall Score: ${score}/100`);
    console.log(`   Issues: ${issues?.length ?? 0}`);

    // Category scores
    const catScores = result.categoryScores as Record<string, number> | undefined;
    if (catScores && Object.keys(catScores).length > 0) {
      console.log('\n   Category Scores:');
      for (const [cat, s] of Object.entries(catScores)) {
        const bar = '█'.repeat(Math.round(s / 5)) + '░'.repeat(20 - Math.round(s / 5));
        console.log(`     ${cat.padEnd(25)} ${bar} ${s}/100`);
      }
    }

    // Issues
    if (issues && issues.length > 0) {
      console.log('\n   Issues:');
      for (const issue of issues) {
        const sev = issue.severity as string;
        const sevIcon = sev === 'CRITICAL' ? '🛑' : sev === 'WARNING' ? '⚠️' : 'ℹ️';
        console.log(`     ${sevIcon} [${sev}] ${issue.title}`);
        if (issue.suggestion) {
          console.log(`        → ${issue.suggestion}`);
        }
      }
    }

    // Summary
    if (summary) {
      console.log(`\n   Summary: ${summary}`);
    }

    // Tier/quota info
    const quota = result.quota as Record<string, number> | undefined;
    if (quota) {
      console.log(`\n   Quota: ${quota.used}/${quota.limit} (${quota.remaining} remaining)`);
    }

    console.log('');
  }

  // Exit code based on threshold
  const score = result.overallScore as number;
  if (args.threshold > 0 && score < args.threshold) {
    if (args.format === 'text') {
      console.log(`❌ FAILED: Score ${score} is below threshold ${args.threshold}`);
    }
    process.exit(1);
  } else if (args.format === 'text' && args.threshold > 0) {
    console.log(`✅ PASSED: Score ${score} meets threshold ${args.threshold}`);
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(2);
});
