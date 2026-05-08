import type { RequestHandler } from './$types.js';
import { error, json } from '@sveltejs/kit';
import { matchRepo, tournamentRepo, throwRepo } from '$lib/server/db.js';

/**
 * POST /api/tournaments/[id]/matches/swap
 * Body: { matchIdA: string, matchIdB: string }
 *
 * Swaps the home/away club assignments between two scheduled matches in the
 * SAME round of the SAME tournament. Match UUIDs and rowids stay unchanged
 * (so existing URLs and bracket positions are preserved); only the team
 * pairings move. Refuses if either match is in_progress / completed or has
 * persisted throws.
 */
export const POST: RequestHandler = async ({ params, request }) => {
	const tournament = await tournamentRepo.getById(params.id);
	if (!tournament) throw error(404, 'Turnier nicht gefunden');

	let body: { matchIdA?: unknown; matchIdB?: unknown };
	try {
		body = (await request.json()) as { matchIdA?: unknown; matchIdB?: unknown };
	} catch {
		throw error(400, 'Invalid JSON');
	}
	const a = typeof body.matchIdA === 'string' ? body.matchIdA : '';
	const b = typeof body.matchIdB === 'string' ? body.matchIdB : '';
	if (!a || !b || a === b) throw error(400, 'matchIdA und matchIdB erforderlich (ungleich)');

	const ma = await matchRepo.getById(a);
	const mb = await matchRepo.getById(b);
	if (!ma || !mb) throw error(404, 'Match nicht gefunden');
	if (ma.tournament_id !== params.id || mb.tournament_id !== params.id) {
		throw error(400, 'Matches gehoeren zu unterschiedlichen Turnieren');
	}
	if ((ma.round ?? null) !== (mb.round ?? null)) {
		throw error(400, 'Tausch nur innerhalb derselben Runde moeglich');
	}
	if (ma.status !== 'scheduled' || mb.status !== 'scheduled') {
		throw error(409, 'Nur geplante Matches duerfen getauscht werden');
	}
	if (
		ma.home_legs_won > 0 || ma.away_legs_won > 0 ||
		mb.home_legs_won > 0 || mb.away_legs_won > 0
	) {
		throw error(409, 'Matches mit Legs-Stand koennen nicht getauscht werden');
	}
	const [throwsA, throwsB] = await Promise.all([
		throwRepo.getByMatch(a),
		throwRepo.getByMatch(b)
	]);
	if (throwsA.length > 0 || throwsB.length > 0) {
		throw error(409, 'Matches mit gespeicherten Wuerfen koennen nicht getauscht werden');
	}

	await matchRepo.update(a, {
		home_club: mb.home_club,
		away_club: mb.away_club
	});
	await matchRepo.update(b, {
		home_club: ma.home_club,
		away_club: ma.away_club
	});

	const updatedA = await matchRepo.getById(a);
	const updatedB = await matchRepo.getById(b);
	return json({ success: true, matchA: updatedA, matchB: updatedB });
};
