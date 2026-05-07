import type { Player } from '$lib/types/club.js';
import type { DartThrow } from '$lib/types/game.js';
import type { GameSnapshot } from '$lib/stores/game.svelte.js';
import { safeRandomUUID } from './uuid.js';

/**
 * Rebuilds a GameSnapshot from a list of persisted dart throws so a 501/301
 * leg can be resumed on a different device (where localStorage is empty).
 *
 * Throws must be sorted by (turn_number, dart_number).
 */
export function rebuildSnapshotFromThrows(args: {
	throws: DartThrow[];
	matchId: string;
	homePlayer: Player;
	awayPlayer: Player;
	startingScore: number;
	softCheckout: boolean;
	legNumber: number;
	startingPlayerId?: string;
}): GameSnapshot {
	const {
		throws,
		matchId,
		homePlayer,
		awayPlayer,
		startingScore,
		softCheckout,
		legNumber,
		startingPlayerId
	} = args;

	let home_remaining = startingScore;
	let away_remaining = startingScore;
	let current_player_id = startingPlayerId ?? homePlayer.id;
	let current_turn = 1;
	let current_dart: 1 | 2 | 3 = 1;
	let status: 'in_progress' | 'completed' = 'in_progress';
	let winner_player_id: string | null = null;

	if (throws.length > 0) {
		// Latest throw per player → that player's remaining_score
		const latestHome = [...throws].reverse().find((t) => t.player_id === homePlayer.id);
		const latestAway = [...throws].reverse().find((t) => t.player_id === awayPlayer.id);
		if (latestHome) home_remaining = latestHome.remaining_score;
		if (latestAway) away_remaining = latestAway.remaining_score;

		// Whose turn is next?
		const last = throws[throws.length - 1];
		const turnEnded = last.dart_number === 3 || last.is_bust;
		if (turnEnded) {
			current_player_id =
				last.player_id === homePlayer.id ? awayPlayer.id : homePlayer.id;
			current_turn = last.turn_number + 1;
			current_dart = 1;
		} else {
			current_player_id = last.player_id;
			current_turn = last.turn_number;
			current_dart = ((last.dart_number + 1) as 1 | 2 | 3);
		}

		if (home_remaining === 0) {
			status = 'completed';
			winner_player_id = homePlayer.id;
		} else if (away_remaining === 0) {
			status = 'completed';
			winner_player_id = awayPlayer.id;
		}
	}

	return {
		id: safeRandomUUID(),
		match_id: matchId,
		leg_number: legNumber,
		home_player: homePlayer,
		away_player: awayPlayer,
		starting_score: startingScore,
		softCheckout,
		home_remaining,
		away_remaining,
		current_player_id,
		current_turn,
		current_dart,
		throws,
		status,
		winner_player_id
	};
}
