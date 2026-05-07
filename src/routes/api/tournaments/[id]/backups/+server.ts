import type { RequestHandler } from './$types.js';
import { error, json } from '@sveltejs/kit';
import { rawDb, tournamentBackupRepo, tournamentRepo } from '$lib/server/db.js';
import { captureTournamentSnapshot } from '$lib/server/tournament-backup-service.js';

/**
 * GET /api/tournaments/[id]/backups → list all backups for this tournament.
 */
export const GET: RequestHandler = async ({ params }) => {
	const tournament = await tournamentRepo.getById(params.id);
	if (!tournament) throw error(404, 'Turnier nicht gefunden');
	return json({ backups: tournamentBackupRepo.list(params.id) });
};

/**
 * POST /api/tournaments/[id]/backups → create a backup snapshot.
 * Body: { label?: string }
 */
export const POST: RequestHandler = async ({ params, request }) => {
	const tournament = await tournamentRepo.getById(params.id);
	if (!tournament) throw error(404, 'Turnier nicht gefunden');

	let label: string | null = null;
	try {
		const body = (await request.json().catch(() => ({}))) as { label?: unknown };
		if (typeof body.label === 'string' && body.label.trim()) {
			label = body.label.trim().slice(0, 200);
		}
	} catch {
		/* empty body OK */
	}

	const payload = captureTournamentSnapshot(rawDb, params.id);
	const summary = tournamentBackupRepo.create(params.id, JSON.stringify(payload), label);
	return json(summary);
};
