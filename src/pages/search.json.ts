import type { APIRoute } from 'astro';
import { lessons } from '@/lessons';
import { modules } from '@/lessons/modules';
import { buildSearchIndex } from '@/lib/search';

export const GET: APIRoute = () =>
  new Response(JSON.stringify(buildSearchIndex(lessons, modules)), {
    headers: { 'Content-Type': 'application/json' },
  });
