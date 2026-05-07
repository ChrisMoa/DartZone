import type { RequestHandler } from './$types.js';
import { error, json } from '@sveltejs/kit';
import { matchRepo, throwRepo } from '$lib/server/db.js';
import type { DartThrow, Multiplier, SectorValue } from '$lib/types/game.js';

/**
 * GET /api/matches/[matchId]/throws?leg=N
 * Returns all persisted throws for the given match (optionally scoped to a leg).
 * Used by the play page to rehydrate mid-leg state on a different device when
 * no localStorage snapshot is available.
 */
export const GET: RequestHandler = async ({ params, url }) => {
	const match = await matchRepo.getById(params.matchId);
	if (!match) throw error(404, 'Spiel nicht gefunden');

	const legParam = url.searchParams.get('leg');
	const legNumber = legParam ? Number(legParam) : null;

	const throws =
		legNumber !== null && Number.isFinite(legNumber)
			? await throwRepo.getByMatchAndLeg(params.matchId, legNumber)
			: await throwRepo.getByMatch(params.matchId);

	return json({ throws });
};

/**
 * POST /api/matches/[matchId]/throws
 * Appends a single dart throw. Idempotent on `id` (INSERT OR IGNORE) so retries
 * don't double-insert.
 */
export const POST: RequestHandler = async ({ params, request }) => {
	const match = await matchRepo.getById(params.matchId);
	if (!match) throw error(404, 'Spiel nicht gefunden');

	const body = (await request.json().catch(() => null)) as Partial<DartThrow & { leg_number: number }> | null;
	if (!body) throw error(400, 'Invalid JSON');

	const required: (keyof (DartThrow & { leg_number: number }))[] = [
		'id',
		'player_id',
		'turn_number',
		'dart_number',
		'sector',
		'multiplier',
		'score',
		'remaining_score',
		'leg_number'
	];
	for (const k of required) {
		if (body[k] === undefined || body[k] === null) {
			throw error(400, `Missing field: ${k}`);
		}
	}

	await throwRepo.appendOne({
		id: body.id!,
		game_id: params.matchId,
		player_id: body.player_id!,
		turn_number: body.turn_number!,
		dart_number: body.dart_number as 1 | 2 | 3,
		sector: body.sector as SectorValue,
		multiplier: body.multiplier as Multiplier,
		score: body.score!,
		remaining_score: body.remaining_score!,
		is_bust: !!body.is_bust,
		thrown_at: body.thrown_at ?? new Date().toISOString(),
		leg_number: body.leg_number!
	});

	return json({ success: true });
};

/**
 * DELETE /api/matches/[matchId]/throws?id=<throwId>
 * Used on undo to remove the just-appended throw from the durable store.
 * Idempotent — no-op if the row no longer exists.
 */
export const DELETE: RequestHandler = async ({ params, url }) => {
	const id = url.searchParams.get('id');
	if (!id) throw error(400, 'id query parameter required');
	const match = await matchRepo.getById(params.matchId);
	if (!match) throw error(404, 'Spiel nicht gefunden');

	const removed = await throwRepo.deleteById(id);
	return json({ success: true, removed });
};
