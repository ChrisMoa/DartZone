import { describe, it, expect } from 'vitest';
import { rebuildSnapshotFromThrows } from '$lib/utils/game-rebuild.js';
import type { DartThrow, Multiplier, SectorValue } from '$lib/types/game.js';
import type { Player } from '$lib/types/club.js';

const home: Player = {
	id: 'home-1',
	club_id: 'home-club',
	first_name: 'Home',
	last_name: 'Player',
	nickname: null,
	created_at: '2026-01-01T00:00:00Z'
};
const away: Player = {
	id: 'away-1',
	club_id: 'away-club',
	first_name: 'Away',
	last_name: 'Player',
	nickname: null,
	created_at: '2026-01-01T00:00:00Z'
};

function mkThrow(o: Partial<DartThrow> & {
	player_id: string;
	turn_number: number;
	dart_number: 1 | 2 | 3;
	score: number;
	remaining_score: number;
	is_bust?: boolean;
}): DartThrow {
	return {
		id: o.id ?? `t-${o.player_id}-${o.turn_number}-${o.dart_number}`,
		game_id: 'm',
		player_id: o.player_id,
		turn_number: o.turn_number,
		dart_number: o.dart_number,
		sector: (o.sector ?? 20) as SectorValue,
		multiplier: (o.multiplier ?? 1) as Multiplier,
		score: o.score,
		remaining_score: o.remaining_score,
		is_bust: o.is_bust ?? false,
		thrown_at: '2026-05-07T08:00:00Z'
	};
}

describe('rebuildSnapshotFromThrows', () => {
	const baseArgs = {
		matchId: 'm',
		homePlayer: home,
		awayPlayer: away,
		startingScore: 501,
		softCheckout: false,
		legNumber: 1
	};

	it('returns initial state when no throws are persisted', () => {
		const snap = rebuildSnapshotFromThrows({ ...baseArgs, throws: [] });
		expect(snap.home_remaining).toBe(501);
		expect(snap.away_remaining).toBe(501);
		expect(snap.current_player_id).toBe(home.id);
		expect(snap.current_turn).toBe(1);
		expect(snap.current_dart).toBe(1);
		expect(snap.status).toBe('in_progress');
		expect(snap.winner_player_id).toBe(null);
	});

	it('after 1 home throw: home_remaining decremented, dart=2', () => {
		const throws = [
			mkThrow({ player_id: home.id, turn_number: 1, dart_number: 1, score: 60, remaining_score: 441 })
		];
		const snap = rebuildSnapshotFromThrows({ ...baseArgs, throws });
		expect(snap.home_remaining).toBe(441);
		expect(snap.away_remaining).toBe(501);
		expect(snap.current_player_id).toBe(home.id);
		expect(snap.current_turn).toBe(1);
		expect(snap.current_dart).toBe(2);
	});

	it('after a full 3-dart turn by home: switches to away, turn 2, dart 1', () => {
		const throws = [
			mkThrow({ player_id: home.id, turn_number: 1, dart_number: 1, score: 60, remaining_score: 441 }),
			mkThrow({ player_id: home.id, turn_number: 1, dart_number: 2, score: 60, remaining_score: 381 }),
			mkThrow({ player_id: home.id, turn_number: 1, dart_number: 3, score: 60, remaining_score: 321 })
		];
		const snap = rebuildSnapshotFromThrows({ ...baseArgs, throws });
		expect(snap.home_remaining).toBe(321);
		expect(snap.current_player_id).toBe(away.id);
		expect(snap.current_turn).toBe(2);
		expect(snap.current_dart).toBe(1);
	});

	it('after a bust mid-turn: switches to other player even though dart < 3', () => {
		const throws = [
			mkThrow({ player_id: home.id, turn_number: 1, dart_number: 1, score: 60, remaining_score: 441 }),
			// bust on dart 2 → remaining_score stays at 441 (pre-throw value) per registerThrow contract
			mkThrow({
				player_id: home.id,
				turn_number: 1,
				dart_number: 2,
				score: 0,
				remaining_score: 441,
				is_bust: true
			})
		];
		const snap = rebuildSnapshotFromThrows({ ...baseArgs, throws });
		expect(snap.home_remaining).toBe(441);
		expect(snap.current_player_id).toBe(away.id);
		expect(snap.current_turn).toBe(2);
		expect(snap.current_dart).toBe(1);
	});

	it('alternating turns: after home turn + away turn, back to home turn 3', () => {
		const throws = [
			// Home turn 1 — full
			mkThrow({ player_id: home.id, turn_number: 1, dart_number: 1, score: 60, remaining_score: 441 }),
			mkThrow({ player_id: home.id, turn_number: 1, dart_number: 2, score: 60, remaining_score: 381 }),
			mkThrow({ player_id: home.id, turn_number: 1, dart_number: 3, score: 60, remaining_score: 321 }),
			// Away turn 2 — full
			mkThrow({ player_id: away.id, turn_number: 2, dart_number: 1, score: 26, remaining_score: 475 }),
			mkThrow({ player_id: away.id, turn_number: 2, dart_number: 2, score: 26, remaining_score: 449 }),
			mkThrow({ player_id: away.id, turn_number: 2, dart_number: 3, score: 26, remaining_score: 423 })
		];
		const snap = rebuildSnapshotFromThrows({ ...baseArgs, throws });
		expect(snap.home_remaining).toBe(321);
		expect(snap.away_remaining).toBe(423);
		expect(snap.current_player_id).toBe(home.id);
		expect(snap.current_turn).toBe(3);
		expect(snap.current_dart).toBe(1);
	});

	it('checkout throw (remaining_score=0) marks status completed and sets winner', () => {
		const throws = [
			mkThrow({
				player_id: home.id,
				turn_number: 1,
				dart_number: 1,
				score: 50,
				remaining_score: 0
			})
		];
		const snap = rebuildSnapshotFromThrows({
			...baseArgs,
			startingScore: 50,
			throws
		});
		expect(snap.status).toBe('completed');
		expect(snap.winner_player_id).toBe(home.id);
		expect(snap.home_remaining).toBe(0);
	});

	it('respects custom startingPlayerId for an empty leg', () => {
		const snap = rebuildSnapshotFromThrows({
			...baseArgs,
			throws: [],
			startingPlayerId: away.id
		});
		expect(snap.current_player_id).toBe(away.id);
	});

	it('leg_number and matchId are propagated', () => {
		const snap = rebuildSnapshotFromThrows({ ...baseArgs, throws: [], legNumber: 3 });
		expect(snap.leg_number).toBe(3);
		expect(snap.match_id).toBe('m');
		expect(snap.starting_score).toBe(501);
		expect(snap.softCheckout).toBe(false);
	});
});
