import type { APIRoute } from 'astro';
import { MigrationService } from '@/services/migration.service';

export const GET: APIRoute = async () => {
  const { pending } = await MigrationService.getStatus();
  return new Response(pending ? 'not ready' : 'ready', {
    status: pending ? 503 : 200,
    headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain' },
  });
};
