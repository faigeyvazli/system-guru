import type { APIRoute } from 'astro';
import { liveCourses } from '@/courses';
import { buildSearchIndex } from '@/lib/search';

export const GET: APIRoute = () =>
  new Response(JSON.stringify(buildSearchIndex(liveCourses)), {
    headers: { 'Content-Type': 'application/json' },
  });
