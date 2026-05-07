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

/**
 * Whether a match should be marked completed given a set of leg counts.
 *
 * - Default mode (`playAllLegs=false`): match ends as soon as one side reaches
 *   the legs-to-win threshold (early termination once the winner is decided).
 * - "Play all legs" mode (`playAllLegs=true`): match ends only after all
 *   `setsPerMatch` legs have been played. Winner is whoever has more.
 */
export function isMatchOver(args: {
	homeLegs: number;
	awayLegs: number;
	legsToWin: number;
	setsPerMatch: number;
	playAllLegs: boolean;
}): boolean {
	const { homeLegs, awayLegs, legsToWin, setsPerMatch, playAllLegs } = args;
	if (playAllLegs) return homeLegs + awayLegs >= setsPerMatch;
	return homeLegs >= legsToWin || awayLegs >= legsToWin;
}

/** Convenience: same as isMatchOver but pulls config off the tournament+round. */
export function isMatchOverFor(
	tournament: Tournament,
	round: string | null | undefined,
	homeLegs: number,
	awayLegs: number
): boolean {
	return isMatchOver({
		homeLegs,
		awayLegs,
		legsToWin: getLegsToWin(tournament, round),
		setsPerMatch: getSetsPerMatch(tournament, round),
		playAllLegs: !!tournament.play_all_legs
	});
}

export const KNOCKOUT_ROUND_ORDER = [
	'Runde 1',
	'Achtelfinale',
	'Viertelfinale',
	'Halbfinale',
	'Spiel um Platz 3',
	'Finale'
] as const;

export type KnockoutRound = (typeof KNOCKOUT_ROUND_ORDER)[number];
