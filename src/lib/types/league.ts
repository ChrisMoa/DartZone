import type { Club } from './club.js';

export type TournamentStatus = 'planned' | 'running' | 'finished' | 'aborted';

export interface Tournament {
	id: string;
	name: string;
	game_mode: '501' | '301' | 'cricket';
	format: 'round_robin' | 'knockout';
	legs_per_set: number;
	sets_per_match: number;
	start_date: string | null;
	end_date: string | null;
	status: TournamentStatus;
	organizer_name: string | null;
	has_organizer_logo: boolean;
	organizer_contact: string | null;
	organizer_note: string | null;
	track_players: boolean;
	/** Knockout-only override: per-round best-of-N (sets_per_match) values.
	 *  e.g. {"Achtelfinale": 3, "Viertelfinale": 3, "Halbfinale": 5, "Finale": 5}
	 *  Falls back to the global sets_per_match if a round isn't listed. */
	round_sets_per_match: Record<string, number> | null;
	/** When true, every match plays all `sets_per_match` legs even if one side
	 *  already has more wins than can be caught up. The winner is the side with
	 *  more wins after the final leg. */
	play_all_legs: boolean;
	/** Knockout-only: when true, a 'Spiel um Platz 3' match is auto-created
	 *  alongside the Finale, between the two Halbfinale losers. */
	third_place_match: boolean;
}

export interface Match {
	id: string;
	tournament_id: string;
	home_club: Club;
	away_club: Club;
	round: string | null;
	scheduled_at: string | null;
	status: 'scheduled' | 'in_progress' | 'completed';
	home_legs_won: number;
	away_legs_won: number;
	completed_at: string | null;
}

export interface Standing {
	tournament_id: string;
	club_id: string;
	club_name: string;
	short_name: string;
	crest_url: string | null;
	has_crest: boolean;
	played: number;
	won: number;
	drawn: number;
	lost: number;
	legs_for: number;
	legs_against: number;
	points: number;
}

export interface DrinkingGame {
	id: string;
	tournament_id: string;
	status: 'running' | 'finished';
	created_at: string;
}

export interface DrinkingScore {
	id: string;
	drinking_game_id: string;
	club_id: string;
	club_name: string;
	short_name: string;
	has_crest: boolean;
	primary_color: string;
	drink_count: number;
	updated_at: string;
}
