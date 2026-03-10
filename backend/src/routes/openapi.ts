import { Router } from 'express';

export const openapiRouter = Router();

const OPENAPI_SPEC = {
  openapi: '3.0.3',
  info: {
    title: 'AI Design Reviewer API',
    version: '1.0.0',
    description:
      'Backend API for the AI Design Reviewer Figma plugin. Provides AI-powered design analysis, user authentication, billing, and team management.',
    contact: { email: 'support@aidesignreviewer.com' },
  },
  servers: [
    { url: 'https://api.aidesignreviewer.com/api/v1', description: 'Production' },
    { url: 'http://localhost:3001/api/v1', description: 'Development' },
  ],
  paths: {
    '/health': {
      get: {
        summary: 'Health check',
        tags: ['System'],
        responses: {
          200: {
            description: 'Server status',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/HealthResponse' } },
            },
          },
        },
      },
    },
    '/health/deep': {
      get: {
        summary: 'Deep health check for monitoring services (returns 503 when unhealthy)',
        tags: ['System'],
        responses: {
          200: { description: 'All systems healthy' },
          503: { description: 'One or more systems unhealthy' },
        },
      },
    },
    '/analyze': {
      post: {
        summary: 'Analyze a design frame',
        description:
          'Supports Idempotency-Key header to prevent duplicate processing. Protected by AI circuit breaker (503 when open). Request timeout: 120s.',
        tags: ['Analysis'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [
          {
            name: 'Idempotency-Key',
            in: 'header',
            description: 'Unique key to prevent duplicate processing (cached 5 min)',
            schema: { type: 'string' },
            required: false,
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/AnalyzeRequest' },
            },
          },
        },
        responses: {
          200: {
            description: 'Analysis result',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/AnalyzeResponse' } },
            },
          },
          400: { description: 'Validation error' },
          401: { description: 'Missing or invalid authentication' },
          413: { description: 'Payload too large' },
          429: { description: 'Rate limit exceeded' },
          502: { description: 'AI response parsing failed' },
          503: { description: 'AI circuit breaker open — service temporarily unavailable' },
          504: { description: 'Request timeout (120s)' },
        },
      },
    },
    '/auth/register': {
      post: {
        summary: 'Register a new user',
        tags: ['Authentication'],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/RegisterRequest' } },
          },
        },
        responses: {
          201: { description: 'User created with API key and tokens' },
          400: { description: 'Invalid input' },
          409: { description: 'Email already exists' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/auth/login': {
      post: {
        summary: 'Log in with email and password',
        tags: ['Authentication'],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/LoginRequest' } },
          },
        },
        responses: {
          200: { description: 'Access and refresh tokens' },
          401: { description: 'Invalid credentials' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/auth/refresh': {
      post: {
        summary: 'Refresh an access token',
        tags: ['Authentication'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                properties: { refreshToken: { type: 'string' } },
                required: ['refreshToken'],
              },
            },
          },
        },
        responses: {
          200: { description: 'New access token' },
          400: { description: 'Missing refresh token' },
          401: { description: 'Invalid or expired token' },
        },
      },
    },
    '/auth/forgot-password': {
      post: {
        summary: 'Request a password reset email',
        tags: ['Authentication'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                properties: { email: { type: 'string', format: 'email' } },
                required: ['email'],
              },
            },
          },
        },
        responses: {
          200: { description: 'Reset email sent (always returns 200 to prevent enumeration)' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/auth/reset-password': {
      post: {
        summary: 'Reset password with token',
        tags: ['Authentication'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                properties: {
                  token: { type: 'string' },
                  newPassword: { type: 'string', minLength: 8 },
                },
                required: ['token', 'newPassword'],
              },
            },
          },
        },
        responses: {
          200: { description: 'Password reset successfully' },
          400: { description: 'Invalid or expired token' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/me': {
      get: {
        summary: 'Get current user profile',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        responses: {
          200: { description: 'User profile with usage and recent reviews' },
          401: { description: 'Not authenticated' },
        },
      },
    },
    '/me/rotate-key': {
      post: {
        summary: 'Generate a new API key (invalidates old one)',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        responses: {
          200: { description: 'New API key (shown once)' },
          401: { description: 'Not authenticated' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/me/preferences': {
      patch: {
        summary: 'Update user preferences (severity threshold, industry)',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  severityThreshold: {
                    type: 'string',
                    enum: ['ALL', 'WARNING_UP', 'CRITICAL_ONLY'],
                  },
                  preferredIndustry: {
                    type: 'string',
                    enum: ['general', 'saas', 'ecommerce', 'mobile', 'fintech', 'healthcare'],
                  },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Preferences updated' },
          400: { description: 'Invalid preference value' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/me/design-tokens': {
      get: {
        summary: 'Get current design tokens',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        responses: {
          200: { description: 'Design tokens or null' },
        },
      },
      put: {
        summary: 'Save custom design tokens for AI compliance checks',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  spacingScale: {
                    type: 'array',
                    items: { type: 'number' },
                    description: 'Allowed spacing values in px',
                  },
                  allowedFonts: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'Allowed font families',
                  },
                  maxColors: {
                    type: 'integer',
                    minimum: 1,
                    maximum: 50,
                    description: 'Max unique colors allowed',
                  },
                  primaryColors: {
                    type: 'array',
                    items: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
                  },
                  minBodyFontSize: { type: 'number', minimum: 8, maximum: 32 },
                  customRules: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'Free-text custom rules (max 10)',
                  },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Design tokens saved' },
          400: { description: 'Invalid token values' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/me/integrations/slack': {
      put: {
        summary: 'Save Slack webhook URL for review notifications',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  webhookUrl: {
                    type: 'string',
                    description: 'Slack incoming webhook URL (or null to clear)',
                  },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Webhook saved or cleared' },
          400: { description: 'Invalid webhook URL' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/admin/funnel': {
      get: {
        summary: 'Conversion funnel analytics',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: 'Funnel data with conversion rates' },
          403: { description: 'Admin access required' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/admin/retention': {
      get: {
        summary: 'Weekly active users and retention data',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'weeks',
            in: 'query',
            schema: { type: 'integer', default: 8, minimum: 4, maximum: 12 },
          },
        ],
        responses: {
          200: { description: 'WAU timeline and retention rates' },
          403: { description: 'Admin access required' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/reviews': {
      get: {
        summary: 'List review history (paginated, filterable, sortable)',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'pageSize', in: 'query', schema: { type: 'integer', default: 20, maximum: 50 } },
          {
            name: 'minScore',
            in: 'query',
            schema: { type: 'integer', minimum: 0, maximum: 100 },
            description: 'Filter reviews with score >= value',
          },
          {
            name: 'maxScore',
            in: 'query',
            schema: { type: 'integer', minimum: 0, maximum: 100 },
            description: 'Filter reviews with score <= value',
          },
          {
            name: 'frameName',
            in: 'query',
            schema: { type: 'string' },
            description: 'Search by frame name (case-insensitive substring)',
          },
          {
            name: 'category',
            in: 'query',
            schema: { type: 'string' },
            description: 'Filter by category',
          },
          {
            name: 'dateFrom',
            in: 'query',
            schema: { type: 'string', format: 'date' },
            description: 'Filter reviews from this date',
          },
          {
            name: 'dateTo',
            in: 'query',
            schema: { type: 'string', format: 'date' },
            description: 'Filter reviews until this date',
          },
          {
            name: 'reviewStatus',
            in: 'query',
            schema: {
              type: 'string',
              enum: ['draft', 'pending_review', 'approved', 'changes_requested'],
            },
          },
          {
            name: 'sortBy',
            in: 'query',
            schema: { type: 'string', enum: ['date', 'score'], default: 'date' },
          },
          {
            name: 'sort',
            in: 'query',
            schema: { type: 'string', enum: ['asc', 'desc'], default: 'desc' },
          },
        ],
        responses: {
          200: { description: 'Paginated review list' },
          401: { description: 'Not authenticated' },
        },
      },
    },
    '/reviews/{id}': {
      get: {
        summary: 'Get review detail',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Review detail' },
          404: { description: 'Review not found' },
        },
      },
      delete: {
        summary: 'Delete a review',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Review deleted' },
          404: { description: 'Review not found' },
        },
      },
    },
    '/reviews/{id}/export': {
      get: {
        summary: 'Export review as Markdown report',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          {
            name: 'format',
            in: 'query',
            schema: { type: 'string', enum: ['json', 'markdown', 'html'] },
            description:
              'Response format: markdown (default), json, or html (print-optimized for PDF)',
          },
        ],
        responses: {
          200: {
            description: 'Report in requested format (markdown, JSON, or print-optimized HTML)',
          },
          404: { description: 'Review not found' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/analyze/stream': {
      post: {
        summary: 'Analyze a design frame with SSE streaming',
        tags: ['Analysis'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/AnalyzeRequest' } },
          },
        },
        responses: {
          200: {
            description: 'SSE stream with events: progress, delta, result, done, error',
            content: { 'text/event-stream': { schema: { type: 'string' } } },
          },
          401: { description: 'Missing or invalid authentication' },
          429: { description: 'Rate limit exceeded' },
        },
      },
    },
    '/analyze/batch': {
      post: {
        summary: 'Analyze multiple frames in a batch (Pro/Team only)',
        description:
          'Supports Idempotency-Key header. Per-frame circuit breaker protection. Request timeout: 120s.',
        tags: ['Analysis'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [
          {
            name: 'Idempotency-Key',
            in: 'header',
            description: 'Unique key to prevent duplicate processing (cached 5 min)',
            schema: { type: 'string' },
            required: false,
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['frames'],
                properties: {
                  frames: {
                    type: 'array',
                    maxItems: 5,
                    items: { $ref: '#/components/schemas/AnalyzeRequest' },
                  },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Batch analysis results' },
          400: { description: 'Validation error' },
          403: { description: 'Batch analysis requires Pro or Team plan' },
          429: { description: 'Rate limit exceeded' },
          504: { description: 'Request timeout (120s)' },
        },
      },
    },
    '/reviews/{id}/compare': {
      get: {
        summary: 'Compare review with previous review of the same frame',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: {
            description:
              'Current and previous review with comparison (scoreDelta, issuesDelta, trend, categoryDeltas)',
          },
          404: { description: 'Review not found' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/teams/me/reviews': {
      get: {
        summary: 'Shared review history across all team members',
        tags: ['Teams'],
        security: [{ bearerAuth: [] }, { apiKey: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'pageSize', in: 'query', schema: { type: 'integer', default: 20, maximum: 50 } },
        ],
        responses: {
          200: { description: 'Paginated team reviews with member names' },
          404: { description: 'Not in a team' },
        },
      },
    },
    '/teams/me/analytics': {
      get: {
        summary: 'Team analytics: score trends, category averages, member activity',
        tags: ['Teams'],
        security: [{ bearerAuth: [] }, { apiKey: [] }],
        parameters: [
          {
            name: 'days',
            in: 'query',
            schema: { type: 'integer', default: 30, minimum: 7, maximum: 90 },
          },
        ],
        responses: {
          200: { description: 'Team analytics data (timeline, averages, trends)' },
          404: { description: 'Not in a team' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/reviews/{id}/issues/{issueIndex}': {
      patch: {
        summary: 'Update issue status (accepted/dismissed/open)',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          {
            name: 'issueIndex',
            in: 'path',
            required: true,
            schema: { type: 'integer', minimum: 0 },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['status'],
                properties: {
                  status: { type: 'string', enum: ['open', 'accepted', 'dismissed'] },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Issue status updated' },
          400: { description: 'Invalid status or issue index' },
          404: { description: 'Review not found' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/me/account': {
      delete: {
        summary: 'Delete account and all associated data (GDPR)',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  password: {
                    type: 'string',
                    description: 'Password confirmation (required for registered users)',
                  },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Account and all data permanently deleted' },
          400: { description: 'Password confirmation required' },
          401: { description: 'Incorrect password' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/me/password': {
      patch: {
        summary: 'Change password',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['currentPassword', 'newPassword'],
                properties: {
                  currentPassword: { type: 'string' },
                  newPassword: { type: 'string', minLength: 8 },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Password changed' },
          400: { description: 'Invalid input or no password set' },
          401: { description: 'Current password incorrect' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/reviews/export/csv': {
      get: {
        summary: 'Bulk export all reviews as CSV',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        responses: {
          200: { description: 'CSV file with all reviews (Content-Disposition: attachment)' },
          401: { description: 'Not authenticated' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/me/webhooks': {
      get: {
        summary: 'List configured webhooks',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        responses: {
          200: { description: 'Array of webhook configurations' },
        },
      },
      post: {
        summary: 'Add a new webhook for event notifications',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['url', 'events'],
                properties: {
                  url: { type: 'string', format: 'uri', description: 'HTTPS webhook URL' },
                  events: {
                    type: 'array',
                    items: {
                      type: 'string',
                      enum: [
                        'analysis_completed',
                        'review_status_changed',
                        'issue_status_changed',
                        'review_exported',
                      ],
                    },
                  },
                  label: { type: 'string', description: 'Optional label for the webhook' },
                },
              },
            },
          },
        },
        responses: {
          201: { description: 'Webhook added' },
          400: { description: 'Invalid URL, events, or limit reached' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/me/webhooks/{index}': {
      delete: {
        summary: 'Remove a webhook by index',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [
          { name: 'index', in: 'path', required: true, schema: { type: 'integer', minimum: 0 } },
        ],
        responses: {
          200: { description: 'Webhook removed' },
          404: { description: 'Webhook not found' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/reviews/{id}/export-issues': {
      post: {
        summary: 'Generate issue tracker payloads (Jira or Linear) from review issues',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['issues', 'platform'],
                properties: {
                  issues: { type: 'array', items: { $ref: '#/components/schemas/Issue' } },
                  platform: { type: 'string', enum: ['jira', 'linear'] },
                  projectKey: { type: 'string', description: 'Jira project key (e.g. "DES")' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Array of formatted issue payloads for the selected platform' },
          400: { description: 'Missing issues array or invalid platform' },
          404: { description: 'Review not found' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/reviews/{id}/status': {
      patch: {
        summary:
          'Update review workflow status (draft → pending_review → approved/changes_requested)',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['status'],
                properties: {
                  status: {
                    type: 'string',
                    enum: ['draft', 'pending_review', 'approved', 'changes_requested'],
                  },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Review status updated with transition info' },
          400: { description: 'Invalid status or disallowed transition' },
          404: { description: 'Review not found' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/reviews/{id}/notes': {
      get: {
        summary: 'Get all notes for a review',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Array of notes' },
          404: { description: 'Review not found' },
        },
      },
      post: {
        summary: 'Add a note to a review',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['text'],
                properties: {
                  text: { type: 'string', maxLength: 2000 },
                },
              },
            },
          },
        },
        responses: {
          201: { description: 'Note added with index' },
          400: { description: 'Invalid note text' },
          404: { description: 'Review not found' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/reviews/{id}/figma-comments': {
      post: {
        summary: 'Generate structured Figma comment data from review issues',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['issues'],
                properties: {
                  issues: { type: 'array', items: { $ref: '#/components/schemas/Issue' } },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Array of Figma comment objects with text, severity, nodeIds' },
          400: { description: 'Missing issues array' },
          404: { description: 'Review not found' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/reviews/{id}/share': {
      post: {
        summary: 'Generate a public share link for a review',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Share token and URL' },
          404: { description: 'Review not found' },
          503: { description: 'Database not available' },
        },
      },
      delete: {
        summary: 'Revoke a share link for a review',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Share link revoked' },
          404: { description: 'Review not found' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/reviews/shared/{token}': {
      get: {
        summary: 'Access a shared review (no authentication required)',
        tags: ['Reviews'],
        parameters: [
          {
            name: 'token',
            in: 'path',
            required: true,
            schema: { type: 'string', minLength: 32, maxLength: 32 },
          },
        ],
        responses: {
          200: { description: 'Shared review data (sanitized — no userId or raw issues)' },
          400: { description: 'Invalid share token' },
          404: { description: 'Shared review not found or revoked' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/auth/verify-email': {
      post: {
        summary: 'Verify email address with token sent during registration',
        tags: ['Authentication'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { properties: { token: { type: 'string' } }, required: ['token'] },
            },
          },
        },
        responses: {
          200: { description: 'Email verified successfully' },
          400: { description: 'Invalid or expired verification token' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/auth/resend-verification': {
      post: {
        summary: 'Resend email verification link',
        tags: ['Authentication'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                properties: { email: { type: 'string', format: 'email' } },
                required: ['email'],
              },
            },
          },
        },
        responses: {
          200: {
            description: 'Verification email sent (always returns 200 to prevent enumeration)',
          },
          503: { description: 'Database not available' },
        },
      },
    },
    '/auth/logout-all': {
      post: {
        summary: 'Invalidate all existing tokens (logout from all devices)',
        tags: ['Authentication'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        responses: {
          200: { description: 'All sessions invalidated' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/admin/users': {
      get: {
        summary: 'List all users (paginated, filterable)',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 100 } },
          { name: 'tier', in: 'query', schema: { type: 'string', enum: ['free', 'pro', 'team'] } },
          { name: 'active', in: 'query', schema: { type: 'string', enum: ['true', 'false'] } },
          { name: 'verified', in: 'query', schema: { type: 'string', enum: ['true', 'false'] } },
          {
            name: 'search',
            in: 'query',
            schema: { type: 'string' },
            description: 'Search by email or display name',
          },
        ],
        responses: {
          200: { description: 'Paginated user list' },
          403: { description: 'Admin access required' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/admin/users/{id}': {
      patch: {
        summary: 'Update user (deactivate, change tier)',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  isActive: { type: 'boolean' },
                  tier: { type: 'string', enum: ['free', 'pro', 'team'] },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'User updated' },
          400: { description: 'No valid fields to update' },
          403: { description: 'Admin access required' },
          404: { description: 'User not found' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/reviews/{id}/tags': {
      post: {
        summary: 'Add tags to a review',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['tags'],
                properties: { tags: { type: 'array', items: { type: 'string', maxLength: 30 } } },
              },
            },
          },
        },
        responses: {
          200: { description: 'Tags updated' },
          400: { description: 'Invalid tags' },
          404: { description: 'Review not found' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/reviews/{id}/tags/{tag}': {
      delete: {
        summary: 'Remove a tag from a review',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'tag', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: {
          200: { description: 'Tag removed' },
          404: { description: 'Review not found' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/reviews/{id}/pin': {
      post: {
        summary: 'Pin a review',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Review pinned' },
          404: { description: 'Review not found' },
          503: { description: 'Database not available' },
        },
      },
      delete: {
        summary: 'Unpin a review',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Review unpinned' },
          404: { description: 'Review not found' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/me/usage/history': {
      get: {
        summary: 'Monthly usage breakdown (last 6 months by default)',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [
          {
            name: 'months',
            in: 'query',
            schema: { type: 'integer', default: 6, minimum: 1, maximum: 12 },
          },
        ],
        responses: {
          200: { description: 'Array of monthly usage records' },
        },
      },
    },
    '/me/stats': {
      get: {
        summary: 'Personal analytics — avg score, trends, top categories',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        responses: {
          200: { description: 'Personal stats object' },
        },
      },
    },
    '/me/profile': {
      patch: {
        summary: 'Update profile (displayName, email with re-verification)',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  displayName: { type: 'string', maxLength: 100 },
                  email: { type: 'string', format: 'email' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Profile updated' },
          400: { description: 'Invalid input' },
          409: { description: 'Email already taken' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/me/notifications': {
      patch: {
        summary: 'Update notification preferences',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  emailOnAnalysisComplete: { type: 'boolean' },
                  emailWeeklyDigest: { type: 'boolean' },
                  emailSecurityAlerts: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Notification preferences updated' },
          400: { description: 'No valid fields provided' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/me/webhooks/{index}/test': {
      post: {
        summary: 'Send a test payload to a webhook to verify connectivity',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [
          { name: 'index', in: 'path', required: true, schema: { type: 'integer', minimum: 0 } },
        ],
        responses: {
          200: { description: 'Test result with success/failure and status code' },
          400: { description: 'Invalid webhook index' },
          404: { description: 'Webhook not found' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/reviews/{id}/archive': {
      post: {
        summary: 'Archive a review',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Review archived' },
          404: { description: 'Review not found' },
          503: { description: 'Database not available' },
        },
      },
      delete: {
        summary: 'Unarchive a review',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Review unarchived' },
          404: { description: 'Review not found' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/billing/checkout-session': {
      post: {
        summary: 'Create a Lemon Squeezy checkout session',
        tags: ['Billing'],
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                properties: { plan: { type: 'string', enum: ['pro', 'team'] } },
                required: ['plan'],
              },
            },
          },
        },
        responses: {
          200: { description: 'Checkout URL' },
          503: { description: 'Billing not configured' },
        },
      },
    },
    '/billing/portal': {
      post: {
        summary: 'Get Lemon Squeezy Customer Portal URL',
        tags: ['Billing'],
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: 'Portal URL' },
          400: { description: 'No billing account' },
        },
      },
    },
    '/teams': {
      post: {
        summary: 'Create a new team',
        tags: ['Teams'],
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                properties: { name: { type: 'string', minLength: 2 } },
                required: ['name'],
              },
            },
          },
        },
        responses: {
          201: { description: 'Team created' },
          409: { description: 'Already in a team' },
        },
      },
    },
    '/teams/me': {
      get: {
        summary: 'Get current user team',
        tags: ['Teams'],
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'Team details or null' } },
      },
    },
    '/teams/invite': {
      post: {
        summary: 'Invite a member to the team',
        tags: ['Teams'],
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                properties: {
                  email: { type: 'string', format: 'email' },
                  role: { type: 'string', enum: ['admin', 'member'] },
                },
                required: ['email'],
              },
            },
          },
        },
        responses: {
          200: { description: 'Invite token and expiry' },
          403: { description: 'Not an owner or admin' },
        },
      },
    },
    '/teams/accept': {
      post: {
        summary: 'Accept a team invite',
        tags: ['Teams'],
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { properties: { token: { type: 'string' } }, required: ['token'] },
            },
          },
        },
        responses: {
          200: { description: 'Joined team' },
          404: { description: 'Invalid or expired invite' },
          409: { description: 'Already in a team' },
        },
      },
    },
    '/teams/leave': {
      post: {
        summary: 'Leave current team',
        tags: ['Teams'],
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: 'Left team' },
          400: { description: 'Owner cannot leave' },
          404: { description: 'Not in a team' },
        },
      },
    },
    '/admin/stats': {
      get: {
        summary: 'Admin dashboard metrics',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: 'Dashboard stats' },
          403: { description: 'Admin access required' },
        },
      },
    },
    '/admin/audit-logs': {
      get: {
        summary: 'Paginated audit trail with filters',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 50, maximum: 100 } },
          {
            name: 'action',
            in: 'query',
            schema: { type: 'string' },
            description: 'Filter by audit action',
          },
          {
            name: 'actorId',
            in: 'query',
            schema: { type: 'string' },
            description: 'Filter by actor user ID',
          },
          {
            name: 'targetType',
            in: 'query',
            schema: { type: 'string', enum: ['user', 'review', 'system'] },
          },
          {
            name: 'from',
            in: 'query',
            schema: { type: 'string', format: 'date-time' },
            description: 'Start date filter',
          },
          {
            name: 'to',
            in: 'query',
            schema: { type: 'string', format: 'date-time' },
            description: 'End date filter',
          },
        ],
        responses: {
          200: { description: 'Paginated audit log entries' },
          403: { description: 'Admin access required' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/admin/scheduler/trigger': {
      post: {
        summary: 'Manually trigger a scheduled job',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                properties: { job: { type: 'string', enum: ['weekly_digest', 'webhook_retries'] } },
                required: ['job'],
              },
            },
          },
        },
        responses: {
          200: { description: 'Job executed with result summary' },
          400: { description: 'Invalid or missing job name' },
          403: { description: 'Admin access required' },
        },
      },
    },
    '/reviews/bulk/delete': {
      post: {
        summary: 'Bulk delete reviews (max 50)',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                properties: { ids: { type: 'array', items: { type: 'string' }, maxItems: 50 } },
                required: ['ids'],
              },
            },
          },
        },
        responses: {
          200: { description: 'Deleted count' },
          400: { description: 'Invalid input' },
          401: { description: 'Unauthorized' },
        },
      },
    },
    '/reviews/bulk/archive': {
      post: {
        summary: 'Bulk archive/unarchive reviews (max 50)',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                properties: {
                  ids: { type: 'array', items: { type: 'string' }, maxItems: 50 },
                  archived: { type: 'boolean' },
                },
                required: ['ids', 'archived'],
              },
            },
          },
        },
        responses: {
          200: { description: 'Modified count' },
          400: { description: 'Invalid input' },
          401: { description: 'Unauthorized' },
        },
      },
    },
    '/reviews/bulk/tags': {
      post: {
        summary: 'Bulk add/remove tags on reviews (max 50)',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                properties: {
                  ids: { type: 'array', items: { type: 'string' }, maxItems: 50 },
                  add: { type: 'array', items: { type: 'string' } },
                  remove: { type: 'array', items: { type: 'string' } },
                },
                required: ['ids'],
              },
            },
          },
        },
        responses: {
          200: { description: 'Modified count' },
          400: { description: 'Invalid input' },
          401: { description: 'Unauthorized' },
        },
      },
    },
    '/me/data-export': {
      post: {
        summary: 'GDPR data export — download all personal data as JSON',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        responses: {
          200: { description: 'Full data export JSON with Content-Disposition header' },
          401: { description: 'Unauthorized' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/reviews/{id}/comments': {
      get: {
        summary: 'List comments for a review',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Array of comments' },
          404: { description: 'Review not found' },
        },
      },
      post: {
        summary: 'Add a comment to a review',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                properties: {
                  text: { type: 'string', maxLength: 2000 },
                  parentCommentId: { type: 'string' },
                  issueIndex: { type: 'integer' },
                },
                required: ['text'],
              },
            },
          },
        },
        responses: {
          201: { description: 'Comment created' },
          400: { description: 'Invalid input' },
          404: { description: 'Review not found' },
        },
      },
    },
    '/reviews/{id}/comments/{commentId}': {
      patch: {
        summary: 'Edit own comment',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'commentId', in: 'path', required: true, schema: { type: 'string' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                properties: { text: { type: 'string', maxLength: 2000 } },
                required: ['text'],
              },
            },
          },
        },
        responses: {
          200: { description: 'Comment updated' },
          404: { description: 'Comment not found or not yours' },
        },
      },
      delete: {
        summary: 'Delete own comment',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'commentId', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: {
          200: { description: 'Comment deleted' },
          404: { description: 'Comment not found or not yours' },
        },
      },
    },
    '/reviews/filters/saved': {
      get: {
        summary: 'List saved filters',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        responses: {
          200: { description: 'Array of saved filters' },
        },
      },
      post: {
        summary: 'Create a saved filter',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                properties: {
                  name: { type: 'string', maxLength: 100 },
                  filters: { type: 'object' },
                },
                required: ['name', 'filters'],
              },
            },
          },
        },
        responses: {
          201: { description: 'Filter saved' },
          400: { description: 'Invalid input or limit reached' },
        },
      },
    },
    '/reviews/filters/saved/{filterId}': {
      delete: {
        summary: 'Delete a saved filter',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'filterId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Filter deleted' },
          404: { description: 'Filter not found' },
        },
      },
    },
    '/me/notifications/test': {
      post: {
        summary: 'Send a test notification (dry-run)',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                properties: {
                  type: {
                    type: 'string',
                    enum: ['analysis_complete', 'weekly_digest', 'security_alert'],
                  },
                },
                required: ['type'],
              },
            },
          },
        },
        responses: {
          200: { description: 'Test notification triggered' },
          400: { description: 'Invalid notification type' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/me/webhooks/secret': {
      post: {
        summary: 'Generate or rotate webhook signing secret',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        responses: {
          200: { description: 'New webhook secret returned' },
          503: { description: 'Database not available' },
        },
      },
      get: {
        summary: 'View current webhook signing secret',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        responses: {
          200: { description: 'Current webhook secret (or null)' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/me/webhooks/{index}/deliveries': {
      get: {
        summary: 'Webhook delivery history (paginated, 30-day TTL)',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [
          { name: 'index', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 100 } },
        ],
        responses: {
          200: { description: 'Paginated delivery history' },
          400: { description: 'Invalid webhook index' },
        },
      },
    },
    '/reviews/{id}/assign': {
      patch: {
        summary: 'Set assignees for a review (max 10)',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                properties: {
                  assignedTo: { type: 'array', items: { type: 'string' }, maxItems: 10 },
                },
                required: ['assignedTo'],
              },
            },
          },
        },
        responses: {
          200: { description: 'Assignees set' },
          400: { description: 'Invalid input' },
          404: { description: 'Review not found' },
        },
      },
    },
    '/me/quota': {
      get: {
        summary: 'Proactive quota status check',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        responses: {
          200: {
            description: 'Quota status with tier, usage, limits, and warning flag',
            content: {
              'application/json': {
                schema: {
                  properties: {
                    tier: { type: 'string' },
                    month: { type: 'string', example: '2026-02' },
                    used: { type: 'integer' },
                    limit: {
                      oneOf: [{ type: 'integer' }, { type: 'string', enum: ['unlimited'] }],
                    },
                    remaining: {
                      oneOf: [{ type: 'integer' }, { type: 'string', enum: ['unlimited'] }],
                    },
                    percentUsed: { type: 'integer' },
                    warning: { type: 'boolean' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/me/webhooks/{index}/replay': {
      post: {
        summary: 'Replay a failed webhook delivery',
        tags: ['User'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'index', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { properties: { deliveryId: { type: 'string' } }, required: ['deliveryId'] },
            },
          },
        },
        responses: {
          200: { description: 'Replay result (success or failure details)' },
          400: { description: 'Invalid index or missing deliveryId' },
          404: { description: 'Delivery not found' },
          503: { description: 'Database not available' },
        },
      },
    },
    '/reviews/{id}/due-date': {
      patch: {
        summary: 'Set or clear due date for a review',
        tags: ['Reviews'],
        security: [{ apiKey: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                properties: { dueDate: { type: 'string', format: 'date-time', nullable: true } },
                required: ['dueDate'],
              },
            },
          },
        },
        responses: {
          200: { description: 'Due date set or cleared' },
          400: { description: 'Invalid date' },
          404: { description: 'Review not found' },
        },
      },
    },
  },
  components: {
    securitySchemes: {
      apiKey: {
        type: 'apiKey',
        in: 'header',
        name: 'X-Api-Key',
        description: 'API key from Figma plugin settings',
      },
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      HealthResponse: {
        type: 'object',
        properties: {
          status: { type: 'string', example: 'ok' },
          timestamp: { type: 'string', format: 'date-time' },
          uptime: { type: 'integer' },
          version: { type: 'string' },
          db: { type: 'string', enum: ['connected', 'disconnected'] },
          memory: {
            type: 'object',
            properties: {
              rss: { type: 'integer' },
              heapUsed: { type: 'integer' },
              heapTotal: { type: 'integer' },
            },
          },
        },
      },
      AnalyzeRequest: {
        type: 'object',
        required: ['sceneGraph', 'screenshot'],
        properties: {
          sceneGraph: { type: 'object', description: 'Figma scene graph extracted by the plugin' },
          screenshot: { type: 'string', description: 'Base64-encoded PNG screenshot of the frame' },
          preCheckIssues: {
            type: 'array',
            items: { $ref: '#/components/schemas/Issue' },
            description: 'Issues found by deterministic pre-checks',
          },
          categories: {
            type: 'array',
            items: {
              type: 'string',
              enum: [
                'SPACING',
                'ALIGNMENT',
                'TYPOGRAPHY',
                'COLOR_ACCESSIBILITY',
                'VISUAL_HIERARCHY',
                'LAYOUT_QUALITY',
                'COMPONENT_CONSISTENCY',
                'GENERAL_UX',
              ],
            },
          },
        },
      },
      AnalyzeResponse: {
        type: 'object',
        properties: {
          overallScore: { type: 'integer', minimum: 0, maximum: 100 },
          categoryScores: { type: 'object', additionalProperties: { type: 'integer' } },
          issues: { type: 'array', items: { $ref: '#/components/schemas/Issue' } },
          summary: { type: 'string' },
          usage: {
            type: 'object',
            properties: {
              inputTokens: { type: 'integer' },
              outputTokens: { type: 'integer' },
              estimatedCost: { type: 'number' },
            },
          },
          meta: {
            type: 'object',
            properties: {
              model: { type: 'string' },
              latencyMs: { type: 'integer' },
              requestId: { type: 'string' },
            },
          },
          quota: {
            type: 'object',
            properties: {
              used: { type: 'integer' },
              limit: { type: 'integer' },
              remaining: { type: 'integer' },
            },
          },
          tier: {
            type: 'object',
            properties: {
              current: { type: 'string' },
              analyzedCategories: { type: 'array', items: { type: 'string' } },
              restrictedCategories: { type: 'array', items: { type: 'string' } },
            },
          },
        },
      },
      Issue: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          category: { type: 'string' },
          severity: { type: 'string', enum: ['CRITICAL', 'WARNING', 'INFO'] },
          title: { type: 'string' },
          description: { type: 'string' },
          suggestion: { type: 'string' },
          affectedNodeIds: { type: 'array', items: { type: 'string' } },
          affectedNodeNames: { type: 'array', items: { type: 'string' } },
        },
      },
      RegisterRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8 },
          displayName: { type: 'string' },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string' },
        },
      },
    },
  },
  tags: [
    { name: 'System', description: 'Health and status endpoints' },
    { name: 'Analysis', description: 'AI-powered design analysis' },
    { name: 'Authentication', description: 'User registration, login, and token management' },
    { name: 'User', description: 'User profile and settings' },
    { name: 'Reviews', description: 'Review history management' },
    { name: 'Billing', description: 'Lemon Squeezy subscription management' },
    { name: 'Teams', description: 'Team collaboration' },
    { name: 'Admin', description: 'Admin-only dashboard metrics' },
  ],
};

// GET /openapi.json — serve the OpenAPI spec
openapiRouter.get('/openapi.json', (_req, res) => {
  res.json(OPENAPI_SPEC);
});
