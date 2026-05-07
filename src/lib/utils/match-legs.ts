import type { Tournament } from '$lib/types/league.js';

/** Effective best-of-N for a given round (falls back to tournament default). */
export function getSetsPerMatch(tournament: Tournament, round: string | null | undefined): number {
	if (
		tournament.round_sets_per_match &&
		round &&
		typeof tournament.round_sets_per_match[round] === 'number'
	) {
		return tournament.round_sets_per_match[round];
	}
	return tournament.sets_per_match;
}

/** Number of legs needed to win a match in the given round. */
export function getLegsToWin(tournament: Tournament, round: string | null | undefined): number {
	return Math.ceil(getSetsPerMatch(tournament, round) / 2);
}

export const KNOCKOUT_ROUND_ORDER = [
	'Runde 1',
	'Achtelfinale',
	'Viertelfinale',
	'Halbfinale',
	'Finale'
] as const;

export type KnockoutRound = (typeof KNOCKOUT_ROUND_ORDER)[number];
