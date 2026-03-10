import { z } from 'zod';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Strip HTML tags from user input to prevent stored XSS. */
function stripHtml(str: string): string {
  return str.replace(/<[^>]*>/g, '').trim();
}

/** Zod transform: strip HTML tags from a string value. */
const sanitized = (schema: z.ZodString) => schema.transform((val) => stripHtml(val));

/** Coerce string to integer, returning undefined for non-numeric strings. */
const optionalInt = z
  .string()
  .optional()
  .transform((val) => {
    if (val === undefined || val === '') return undefined;
    const n = parseInt(val, 10);
    return isNaN(n) ? undefined : n;
  });

/** Coerce string to bounded page number (min 1). */
const pageParam = z
  .string()
  .optional()
  .transform((val) => {
    if (val === undefined || val === '') return 1;
    return Math.max(1, parseInt(val, 10) || 1);
  });

// ---------------------------------------------------------------------------
// Query Parameter Schemas
// ---------------------------------------------------------------------------

export const reviewsQuerySchema = z
  .object({
    page: pageParam,
    pageSize: z
      .string()
      .optional()
      .transform((val) => {
        if (val === undefined || val === '') return 20;
        return Math.min(50, Math.max(1, parseInt(val, 10) || 20));
      }),
    minScore: optionalInt,
    maxScore: optionalInt,
    frameName: sanitized(z.string().max(200, 'Frame name too long.')).optional(),
    category: z.string().max(50).optional(),
    dateFrom: z.string().optional(),
    dateTo: z.string().optional(),
    reviewStatus: z.enum(['draft', 'pending_review', 'approved', 'changes_requested']).optional(),
    tag: z.string().max(50).optional(),
    pinned: z.enum(['true', 'false']).optional(),
    archived: z.enum(['true', 'false', 'all']).optional(),
    sort: z.enum(['asc', 'desc']).optional(),
    sortBy: z.enum(['score', 'date']).optional(),
  })
  .passthrough();

export const auditLogsQuerySchema = z
  .object({
    page: pageParam,
    limit: z
      .string()
      .optional()
      .transform((val) => {
        if (val === undefined || val === '') return 20;
        return Math.min(100, Math.max(1, parseInt(val, 10) || 20));
      }),
    action: z.string().max(50).optional(),
    actorId: z.string().max(50).optional(),
    targetType: z.enum(['user', 'review', 'system']).optional(),
    from: z.string().optional(),
    to: z.string().optional(),
  })
  .passthrough();

export const deliveriesQuerySchema = z
  .object({
    page: pageParam,
    limit: z
      .string()
      .optional()
      .transform((val) => {
        if (val === undefined || val === '') return 20;
        return Math.min(100, Math.max(1, parseInt(val, 10) || 20));
      }),
  })
  .passthrough();

// ---------------------------------------------------------------------------
// Review Comments
// ---------------------------------------------------------------------------

export const createCommentSchema = z.object({
  text: sanitized(
    z.string().min(1, 'Text is required.').max(2000, 'Text must be 2000 characters or fewer.'),
  ),
  parentCommentId: z.string().optional(),
  issueIndex: z.number().int().min(0).optional(),
});

export const editCommentSchema = z.object({
  text: sanitized(
    z.string().min(1, 'Text is required.').max(2000, 'Text must be 2000 characters or fewer.'),
  ),
});

// ---------------------------------------------------------------------------
// Saved Filters
// ---------------------------------------------------------------------------

export const createSavedFilterSchema = z.object({
  name: sanitized(
    z.string().min(1, 'Name is required.').max(100, 'Name must be 100 characters or fewer.'),
  ),
  filters: z.record(z.string(), z.unknown()).refine((obj) => Object.keys(obj).length > 0, {
    message: 'Filters must be a non-empty object.',
  }),
});

// ---------------------------------------------------------------------------
// Bulk Operations
// ---------------------------------------------------------------------------

export const bulkDeleteSchema = z.object({
  ids: z.array(z.string()).min(1, 'At least one ID required.').max(50, 'Maximum 50 IDs.'),
});

export const bulkArchiveSchema = z.object({
  ids: z.array(z.string()).min(1, 'At least one ID required.').max(50, 'Maximum 50 IDs.'),
  archived: z.boolean({ error: '"archived" must be a boolean.' }),
});

export const bulkTagsSchema = z
  .object({
    ids: z.array(z.string()).min(1, 'At least one ID required.').max(50, 'Maximum 50 IDs.'),
    add: z.array(sanitized(z.string())).optional(),
    remove: z.array(sanitized(z.string())).optional(),
  })
  .refine((data) => (data.add && data.add.length > 0) || (data.remove && data.remove.length > 0), {
    message: 'Provide "add" and/or "remove" arrays of tag strings.',
  });

// ---------------------------------------------------------------------------
// Review Assignment
// ---------------------------------------------------------------------------

export const assignReviewSchema = z.object({
  assignedTo: z.array(z.string()).max(10, 'Maximum 10 assignees.'),
});

// ---------------------------------------------------------------------------
// Due Date
// ---------------------------------------------------------------------------

export const setDueDateSchema = z.object({
  dueDate: z.union([
    z.string().refine((s) => !isNaN(new Date(s).getTime()), { message: 'Invalid date format.' }),
    z.null(),
  ]),
});

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

export const addTagsSchema = z.object({
  tags: z
    .array(sanitized(z.string().min(1).max(50)))
    .min(1, 'At least one tag required.')
    .max(20, 'Maximum 20 tags.'),
});

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export const registerSchema = z.object({
  email: z.string().min(1, 'Email is required.').email('Invalid email address.'),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
  displayName: sanitized(z.string().max(100)).optional(),
});

export const loginSchema = z.object({
  email: z.string().min(1, 'Email is required.'),
  password: z.string().min(1, 'Password is required.'),
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required.'),
});

export const forgotPasswordSchema = z.object({
  email: z.string().min(1, 'Email is required.').email('Valid email is required.'),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1, 'Reset token is required.'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters.'),
});

export const verifyEmailSchema = z.object({
  token: z.string().min(1, 'Verification token is required.'),
});

export const resendVerificationSchema = z.object({
  email: z.string().min(1, 'Email is required.').email('Valid email is required.'),
});

// ---------------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------------

export const createTeamSchema = z.object({
  name: sanitized(z.string().min(2, 'Team name is required (min 2 characters).').max(100)),
});

export const teamInviteSchema = z.object({
  email: z.string().min(1, 'Email is required.').email('Valid email is required.'),
  role: z.enum(['member', 'admin']).optional().default('member'),
});

export const teamAcceptSchema = z.object({
  token: z.string().min(1, 'Invite token is required.'),
});

// ---------------------------------------------------------------------------
// Billing
// ---------------------------------------------------------------------------

export const checkoutSessionSchema = z.object({
  plan: z.enum(['pro', 'team'], { error: 'Invalid plan. Choose "pro" or "team".' }),
});

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export const adminUserUpdateSchema = z
  .object({
    isActive: z.boolean().optional(),
    tier: z.enum(['free', 'pro', 'team']).optional(),
  })
  .refine((data) => data.isActive !== undefined || data.tier !== undefined, {
    message: 'No valid fields to update. Allowed: isActive (boolean), tier (free|pro|team).',
  });

// ---------------------------------------------------------------------------
// User Profile & Settings (me.ts)
// ---------------------------------------------------------------------------

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters.'),
});

export const updateProfileSchema = z
  .object({
    displayName: sanitized(
      z
        .string()
        .min(1, 'Display name must be a non-empty string.')
        .max(100, 'Display name must be 100 characters or fewer.'),
    ).optional(),
    email: z.string().email('Invalid email address.').optional(),
  })
  .refine((data) => data.displayName !== undefined || data.email !== undefined, {
    message: 'At least one field (displayName or email) is required.',
  });

export const updateNotificationsSchema = z
  .object({
    emailOnAnalysisComplete: z.boolean().optional(),
    emailWeeklyDigest: z.boolean().optional(),
    emailSecurityAlerts: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.emailOnAnalysisComplete !== undefined ||
      data.emailWeeklyDigest !== undefined ||
      data.emailSecurityAlerts !== undefined,
    {
      message:
        'No valid fields. Allowed: emailOnAnalysisComplete, emailWeeklyDigest, emailSecurityAlerts (booleans).',
    },
  );

export const updatePreferencesSchema = z
  .object({
    severityThreshold: z.enum(['ALL', 'WARNING_UP', 'CRITICAL_ONLY']).optional(),
    preferredIndustry: sanitized(z.string()).optional(),
  })
  .refine((data) => data.severityThreshold !== undefined || data.preferredIndustry !== undefined, {
    message: 'No valid preference fields provided.',
  });
