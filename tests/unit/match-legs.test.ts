import { describe, it, expect } from 'vitest';
import {
	getSetsPerMatch,
	getLegsToWin,
	isMatchOver,
	isMatchOverFor
} from '$lib/utils/match-legs.js';
import type { Tournament } from '$lib/types/league.js';

function makeTournament(overrides: Partial<Tournament> = {}): Tournament {
	return {
		id: 't',
		name: 'T',
		game_mode: '501',
		format: 'knockout',
		legs_per_set: 3,
		sets_per_match: 5,
		start_date: null,
		end_date: null,
		status: 'running',
		organizer_name: null,
		has_organizer_logo: false,
		organizer_contact: null,
		organizer_note: null,
		track_players: false,
		round_sets_per_match: null,
		play_all_legs: false,
		third_place_match: false,
		...overrides
	};
}

describe('getSetsPerMatch', () => {
	it('returns the global default when no per-round override exists', () => {
		expect(getSetsPerMatch(makeTournament(), 'Achtelfinale')).toBe(5);
	});

	it('returns the global default when round is null/undefined', () => {
		const t = makeTournament({ round_sets_per_match: { Finale: 7 } });
		expect(getSetsPerMatch(t, null)).toBe(5);
		expect(getSetsPerMatch(t, undefined)).toBe(5);
	});

	it('returns the per-round override when present', () => {
		const t = makeTournament({
			sets_per_match: 5,
			round_sets_per_match: {
				Achtelfinale: 3,
				Viertelfinale: 3,
				Halbfinale: 5,
				Finale: 7
			}
		});
		expect(getSetsPerMatch(t, 'Achtelfinale')).toBe(3);
		expect(getSetsPerMatch(t, 'Viertelfinale')).toBe(3);
		expect(getSetsPerMatch(t, 'Halbfinale')).toBe(5);
		expect(getSetsPerMatch(t, 'Finale')).toBe(7);
	});

	it('falls back to default when round is not in override map', () => {
		const t = makeTournament({
			sets_per_match: 5,
			round_sets_per_match: { Finale: 7 }
		});
		expect(getSetsPerMatch(t, 'Achtelfinale')).toBe(5);
		expect(getSetsPerMatch(t, 'Halbfinale')).toBe(5);
	});

	it('handles empty override map (treated as no override)', () => {
		const t = makeTournament({ sets_per_match: 5, round_sets_per_match: {} });
		expect(getSetsPerMatch(t, 'Achtelfinale')).toBe(5);
	});
});

describe('getLegsToWin', () => {
	it('returns ceil(setsPerMatch/2)', () => {
		expect(getLegsToWin(makeTournament({ sets_per_match: 1 }), null)).toBe(1);
		expect(getLegsToWin(makeTournament({ sets_per_match: 2 }), null)).toBe(1);
		expect(getLegsToWin(makeTournament({ sets_per_match: 3 }), null)).toBe(2);
		expect(getLegsToWin(makeTournament({ sets_per_match: 4 }), null)).toBe(2);
		expect(getLegsToWin(makeTournament({ sets_per_match: 5 }), null)).toBe(3);
		expect(getLegsToWin(makeTournament({ sets_per_match: 7 }), null)).toBe(4);
		expect(getLegsToWin(makeTournament({ sets_per_match: 11 }), null)).toBe(6);
	});

	it('respects per-round overrides', () => {
		const t = makeTournament({
			sets_per_match: 5,
			round_sets_per_match: { Achtelfinale: 3, Finale: 7 }
		});
		expect(getLegsToWin(t, 'Achtelfinale')).toBe(2); // best of 3 → first to 2
		expect(getLegsToWin(t, 'Finale')).toBe(4); // best of 7 → first to 4
		expect(getLegsToWin(t, 'Halbfinale')).toBe(3); // falls back to default → best of 5 → 3
	});
});

describe('isMatchOver — default mode (early-end on majority)', () => {
	const args = (homeLegs: number, awayLegs: number) => ({
		homeLegs,
		awayLegs,
		legsToWin: 2,
		setsPerMatch: 3,
		playAllLegs: false
	});

	it('best-of-3: 0:0, 1:0, 0:1, 1:1 → not over', () => {
		expect(isMatchOver(args(0, 0))).toBe(false);
		expect(isMatchOver(args(1, 0))).toBe(false);
		expect(isMatchOver(args(0, 1))).toBe(false);
		expect(isMatchOver(args(1, 1))).toBe(false);
	});

	it('best-of-3: 2:0 ends the match (no need for leg 3)', () => {
		expect(isMatchOver(args(2, 0))).toBe(true);
	});

	it('best-of-3: 2:1 ends the match', () => {
		expect(isMatchOver(args(2, 1))).toBe(true);
	});

	it('best-of-3: 0:2 / 1:2 end the match', () => {
		expect(isMatchOver(args(0, 2))).toBe(true);
		expect(isMatchOver(args(1, 2))).toBe(true);
	});

	it('best-of-5: 3:0 / 3:1 / 3:2 end, 2:2 does not', () => {
		const a = (h: number, a: number) => ({
			homeLegs: h,
			awayLegs: a,
			legsToWin: 3,
			setsPerMatch: 5,
			playAllLegs: false
		});
		expect(isMatchOver(a(2, 2))).toBe(false);
		expect(isMatchOver(a(3, 0))).toBe(true);
		expect(isMatchOver(a(3, 1))).toBe(true);
		expect(isMatchOver(a(3, 2))).toBe(true);
		expect(isMatchOver(a(2, 3))).toBe(true);
	});
});

describe('isMatchOver — play_all_legs mode (always play all legs)', () => {
	it('best-of-3: 2:0 still NOT over until leg 3 played', () => {
		const t = (h: number, a: number) => ({
			homeLegs: h,
			awayLegs: a,
			legsToWin: 2,
			setsPerMatch: 3,
			playAllLegs: true
		});
		expect(t(2, 0)).toMatchObject({ playAllLegs: true });
		expect(isMatchOver(t(2, 0))).toBe(false);
		expect(isMatchOver(t(2, 1))).toBe(true); // 3 legs played
		expect(isMatchOver(t(3, 0))).toBe(true); // 3 legs played
		expect(isMatchOver(t(1, 1))).toBe(false);
	});

	it('best-of-5 with play-all: ends only at 5 legs total', () => {
		const t = (h: number, a: number) => ({
			homeLegs: h,
			awayLegs: a,
			legsToWin: 3,
			setsPerMatch: 5,
			playAllLegs: true
		});
		expect(isMatchOver(t(3, 0))).toBe(false); // not over yet, 2 legs remain
		expect(isMatchOver(t(3, 1))).toBe(false);
		expect(isMatchOver(t(3, 2))).toBe(true);
		expect(isMatchOver(t(4, 1))).toBe(true);
		expect(isMatchOver(t(5, 0))).toBe(true);
	});
});

describe('isMatchOverFor (tournament + round wrapper)', () => {
	it('uses per-round override and play_all_legs flag', () => {
		const t = makeTournament({
			sets_per_match: 5,
			round_sets_per_match: { Achtelfinale: 3, Finale: 5 },
			play_all_legs: false
		});
		// Achtelfinale = best of 3, default mode → 2:0 ends the match
		expect(isMatchOverFor(t, 'Achtelfinale', 2, 0)).toBe(true);
		expect(isMatchOverFor(t, 'Achtelfinale', 1, 0)).toBe(false);
		// Finale = best of 5 → 3:0 ends
		expect(isMatchOverFor(t, 'Finale', 3, 0)).toBe(true);
		expect(isMatchOverFor(t, 'Finale', 2, 2)).toBe(false);

		// Now with play_all_legs
		const t2 = makeTournament({
			sets_per_match: 5,
			round_sets_per_match: { Achtelfinale: 3 },
			play_all_legs: true
		});
		// Achtelfinale = 3 legs total, must play all
		expect(isMatchOverFor(t2, 'Achtelfinale', 2, 0)).toBe(false);
		expect(isMatchOverFor(t2, 'Achtelfinale', 2, 1)).toBe(true);
		expect(isMatchOverFor(t2, 'Achtelfinale', 3, 0)).toBe(true);
	});
});
