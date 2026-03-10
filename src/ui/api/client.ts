import type { SceneGraphData, Issue, IssueCategory, AnalysisResult } from '@shared/types';
import { API_BASE_URL } from '@shared/constants';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface AnalyzeRequest {
  sceneGraph: SceneGraphData;
  screenshot: string; // base64
  preCheckIssues: Issue[];
  categories: IssueCategory[];
}

export interface UserProfile {
  id: string;
  email?: string;
  displayName?: string;
  tier: 'free' | 'pro' | 'team';
  trialEndsAt?: string;
  hasSubscription?: boolean;
  createdAt?: string;
  usage: {
    month: string;
    reviewCount: number;
    tokensConsumed: number;
    estimatedCost: number;
  };
  recentReviews: Array<{
    frameName: string;
    overallScore: number;
    issuesCount: number;
    createdAt: string;
  }>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function authHeaders(apiKey: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'X-Api-Key': apiKey,
  };
}

async function handleResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Request failed' }));
    throw new Error(error.error || error.message || `HTTP ${response.status}`);
  }
  return response.json();
}

// ---------------------------------------------------------------------------
// API methods
// ---------------------------------------------------------------------------

export async function analyzeDesign(
  sceneGraph: SceneGraphData,
  screenshot: Uint8Array,
  preCheckIssues: Issue[],
  categories: IssueCategory[],
  apiKey: string,
): Promise<AnalysisResult> {
  const screenshotBase64 = uint8ArrayToBase64(screenshot);

  const request: AnalyzeRequest = {
    sceneGraph,
    screenshot: screenshotBase64,
    preCheckIssues,
    categories,
  };

  const response = await fetch(`${API_BASE_URL}/api/v1/analyze`, {
    method: 'POST',
    headers: authHeaders(apiKey),
    body: JSON.stringify(request),
  });

  return handleResponse<AnalysisResult>(response);
}

export async function fetchProfile(apiKey: string): Promise<UserProfile> {
  const response = await fetch(`${API_BASE_URL}/api/v1/me`, {
    method: 'GET',
    headers: authHeaders(apiKey),
  });

  return handleResponse<UserProfile>(response);
}

export async function rotateApiKey(apiKey: string): Promise<{ apiKey: string }> {
  const response = await fetch(`${API_BASE_URL}/api/v1/me/rotate-key`, {
    method: 'POST',
    headers: authHeaders(apiKey),
  });

  return handleResponse<{ apiKey: string }>(response);
}

// ---------------------------------------------------------------------------
// Review history
// ---------------------------------------------------------------------------

export interface ReviewSummary {
  id: string;
  frameName: string;
  frameSize: { width: number; height: number };
  overallScore: number;
  categoryScores: Record<string, number>;
  issuesCount: number;
  categories: string[];
  aiModel: string;
  latencyMs: number;
  createdAt: string;
}

export interface ReviewListResponse {
  reviews: ReviewSummary[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export async function fetchReviews(
  apiKey: string,
  page = 1,
  pageSize = 20,
): Promise<ReviewListResponse> {
  const response = await fetch(`${API_BASE_URL}/api/v1/reviews?page=${page}&pageSize=${pageSize}`, {
    method: 'GET',
    headers: authHeaders(apiKey),
  });

  return handleResponse<ReviewListResponse>(response);
}

export async function fetchReviewDetail(apiKey: string, reviewId: string): Promise<ReviewSummary> {
  const response = await fetch(`${API_BASE_URL}/api/v1/reviews/${encodeURIComponent(reviewId)}`, {
    method: 'GET',
    headers: authHeaders(apiKey),
  });

  return handleResponse<ReviewSummary>(response);
}

export async function deleteReview(apiKey: string, reviewId: string): Promise<{ message: string }> {
  const response = await fetch(`${API_BASE_URL}/api/v1/reviews/${encodeURIComponent(reviewId)}`, {
    method: 'DELETE',
    headers: authHeaders(apiKey),
  });

  return handleResponse<{ message: string }>(response);
}
