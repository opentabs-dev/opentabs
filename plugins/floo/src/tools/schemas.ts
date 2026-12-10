import { z } from 'zod';

// --- App ---

export const appSchema = z.object({
  id: z.string().describe('App ID'),
  name: z.string().describe('App name'),
  slug: z.string().describe('App slug used in URLs'),
  url: z.string().nullable().describe('Public URL of the deployed app'),
  status: z.string().describe('App status (e.g., "live", "building", "error")'),
  created_at: z.string().describe('ISO 8601 creation timestamp'),
  updated_at: z.string().describe('ISO 8601 last update timestamp'),
});

export type App = z.infer<typeof appSchema>;

export const mapApp = (a: Record<string, unknown>): App => ({
  id: (a.id as string) ?? '',
  name: (a.name as string) ?? '',
  slug: (a.slug as string) ?? '',
  url: (a.url as string) ?? null,
  status: (a.status as string) ?? '',
  created_at: (a.created_at as string) ?? (a.createdAt as string) ?? '',
  updated_at: (a.updated_at as string) ?? (a.updatedAt as string) ?? '',
});

// --- Deploy ---

export const deploySchema = z.object({
  id: z.string().describe('Deploy ID'),
  app_id: z.string().describe('ID of the app this deploy belongs to'),
  status: z.string().describe('Deploy status (e.g., "live", "building", "failed")'),
  url: z.string().nullable().describe('URL this deploy is served from'),
  created_at: z.string().describe('ISO 8601 creation timestamp'),
  finished_at: z.string().nullable().describe('ISO 8601 completion timestamp'),
});

export type Deploy = z.infer<typeof deploySchema>;

export const mapDeploy = (d: Record<string, unknown>): Deploy => ({
  id: (d.id as string) ?? '',
  app_id: (d.app_id as string) ?? (d.appId as string) ?? '',
  status: (d.status as string) ?? '',
  url: (d.url as string) ?? null,
  created_at: (d.created_at as string) ?? (d.createdAt as string) ?? '',
  finished_at: (d.finished_at as string) ?? (d.finishedAt as string) ?? null,
});
