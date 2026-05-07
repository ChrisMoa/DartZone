import type Database from 'better-sqlite3';
import { randomUUID } from 'crypto';

const BACKUP_VERSION = 1;

interface SerializedTournament {
	row: Record<string, unknown>;
	organizer_logo_b64: string | null;
}

export interface BackupPayload {
	version: number;
	captured_at: string;
	tournament: SerializedTournament;
	tournament_clubs: Array<{ club_id: string }>;
	matches: Array<Record<string, unknown>>;
	dart_throws: Array<Record<string, unknown>>;
	drinking_game: Record<string, unknown> | null;
	drinking_scores: Array<Record<string, unknown>>;
	spectator_config: Record<string, unknown> | null;
}

const TOURNAMENT_NON_BLOB_COLUMNS = [
	'id',
	'name',
	'game_mode',
	'format',
	'legs_per_set',
	'sets_per_match',
	'start_date',
	'end_date',
	'status',
	'organizer_name',
	'organizer_logo_mime',
	'organizer_contact',
	'organizer_note',
	'track_players',
	'round_sets_per_match',
	'play_all_legs',
	'third_place_match'
] as const;

/**
 * Captures a complete snapshot of a tournament's persisted state — all the
 * tables that hang off it. The result is JSON-serialisable.
 */
export function captureTournamentSnapshot(
	db: Database.Database,
	tournamentId: string
): BackupPayload {
	const t = db
		.prepare(
			`SELECT ${TOURNAMENT_NON_BLOB_COLUMNS.join(', ')} FROM tournaments WHERE id = ?`
		)
		.get(tournamentId) as Record<string, unknown> | undefined;
	if (!t) throw new Error(`Tournament ${tournamentId} not found`);

	const logoRow = db
		.prepare('SELECT organizer_logo FROM tournaments WHERE id = ?')
		.get(tournamentId) as { organizer_logo: Buffer | null } | undefined;
	const organizer_logo_b64 = logoRow?.organizer_logo
		? Buffer.from(logoRow.organizer_logo).toString('base64')
		: null;

	const tournament_clubs = db
		.prepare('SELECT club_id FROM tournament_clubs WHERE tournament_id = ?')
		.all(tournamentId) as Array<{ club_id: string }>;

	const matches = db
		.prepare('SELECT * FROM matches WHERE tournament_id = ?')
		.all(tournamentId) as Array<Record<string, unknown>>;

	const dart_throws = db
		.prepare(
			`SELECT * FROM dart_throws
			 WHERE match_id IN (SELECT id FROM matches WHERE tournament_id = ?)`
		)
		.all(tournamentId) as Array<Record<string, unknown>>;

	const drinking_game = db
		.prepare('SELECT * FROM drinking_games WHERE tournament_id = ?')
		.get(tournamentId) as Record<string, unknown> | undefined;

	const drinking_scores = drinking_game
		? (db
				.prepare('SELECT * FROM drinking_scores WHERE drinking_game_id = ?')
				.all(drinking_game.id as string) as Array<Record<string, unknown>>)
		: [];

	const spectator_config = db
		.prepare('SELECT * FROM spectator_configs WHERE tournament_id = ?')
		.get(tournamentId) as Record<string, unknown> | undefined;

	return {
		version: BACKUP_VERSION,
		captured_at: new Date().toISOString(),
		tournament: { row: t, organizer_logo_b64 },
		tournament_clubs,
		matches,
		dart_throws,
		drinking_game: drinking_game ?? null,
		drinking_scores,
		spectator_config: spectator_config ?? null
	};
}

/**
 * Restores a tournament's persisted state to match a previously captured
 * snapshot. Runs in a single transaction; failure rolls back.
 *
 * The tournament `id` is not changed. All matches, throws, drinking game/
 * scores, club assignments and spectator config are wiped and recreated
 * from the snapshot.
 */
export function restoreTournamentSnapshot(
	db: Database.Database,
	tournamentId: string,
	payload: BackupPayload
): void {
	if (payload.version !== BACKUP_VERSION) {
		throw new Error(
			`Backup-Version ${payload.version} wird nicht unterstuetzt (erwartet ${BACKUP_VERSION})`
		);
	}
	if (payload.tournament.row.id !== tournamentId) {
		throw new Error('Backup gehoert zu einem anderen Turnier');
	}

	const tx = db.transaction(() => {
		// Wipe everything that hangs off the tournament. Order matters because
		// of foreign keys.
		db
			.prepare(
				`DELETE FROM dart_throws
				 WHERE match_id IN (SELECT id FROM matches WHERE tournament_id = ?)`
			)
			.run(tournamentId);
		db.prepare('DELETE FROM matches WHERE tournament_id = ?').run(tournamentId);
		db
			.prepare(
				`DELETE FROM drinking_scores
				 WHERE drinking_game_id IN (SELECT id FROM drinking_games WHERE tournament_id = ?)`
			)
			.run(tournamentId);
		db.prepare('DELETE FROM drinking_games WHERE tournament_id = ?').run(tournamentId);
		db.prepare('DELETE FROM tournament_clubs WHERE tournament_id = ?').run(tournamentId);
		db.prepare('DELETE FROM spectator_configs WHERE tournament_id = ?').run(tournamentId);

		// Update the tournament row in-place with all snapshot fields.
		const t = payload.tournament.row;
		db
			.prepare(
				`UPDATE tournaments SET
					name = @name, game_mode = @game_mode, format = @format,
					legs_per_set = @legs_per_set, sets_per_match = @sets_per_match,
					start_date = @start_date, end_date = @end_date,
					status = @status, organizer_name = @organizer_name,
					organizer_logo_mime = @organizer_logo_mime,
					organizer_contact = @organizer_contact,
					organizer_note = @organizer_note,
					track_players = @track_players,
					round_sets_per_match = @round_sets_per_match,
					play_all_legs = @play_all_legs,
					third_place_match = @third_place_match
				 WHERE id = @id`
			)
			.run({
				id: t.id,
				name: t.name,
				game_mode: t.game_mode,
				format: t.format,
				legs_per_set: t.legs_per_set,
				sets_per_match: t.sets_per_match,
				start_date: t.start_date,
				end_date: t.end_date,
				status: t.status,
				organizer_name: t.organizer_name,
				organizer_logo_mime: t.organizer_logo_mime,
				organizer_contact: t.organizer_contact,
				organizer_note: t.organizer_note,
				track_players: t.track_players,
				round_sets_per_match: t.round_sets_per_match,
				play_all_legs: t.play_all_legs,
				third_place_match: t.third_place_match
			});

		// Restore organizer logo blob (separate column for binary safety).
		if (payload.tournament.organizer_logo_b64) {
			const buf = Buffer.from(payload.tournament.organizer_logo_b64, 'base64');
			db.prepare('UPDATE tournaments SET organizer_logo = ? WHERE id = ?').run(buf, tournamentId);
		} else {
			db.prepare('UPDATE tournaments SET organizer_logo = NULL WHERE id = ?').run(tournamentId);
		}

		// Re-insert tournament_clubs
		const insertTC = db.prepare(
			'INSERT OR IGNORE INTO tournament_clubs (tournament_id, club_id) VALUES (?, ?)'
		);
		for (const tc of payload.tournament_clubs) insertTC.run(tournamentId, tc.club_id);

		// Re-insert matches
		const insertMatch = db.prepare(
			`INSERT INTO matches (id, tournament_id, home_club_id, away_club_id, round, scheduled_at,
				status, home_legs_won, away_legs_won, completed_at)
			 VALUES (@id, @tournament_id, @home_club_id, @away_club_id, @round, @scheduled_at,
				@status, @home_legs_won, @away_legs_won, @completed_at)`
		);
		for (const m of payload.matches) insertMatch.run(m);

		// Re-insert dart_throws
		const insertThrow = db.prepare(
			`INSERT INTO dart_throws (id, match_id, leg_number, player_id, turn_number, dart_number,
				sector, multiplier, score, remaining_score, is_bust, thrown_at)
			 VALUES (@id, @match_id, @leg_number, @player_id, @turn_number, @dart_number,
				@sector, @multiplier, @score, @remaining_score, @is_bust, @thrown_at)`
		);
		for (const t of payload.dart_throws) insertThrow.run(t);

		// Re-insert drinking_game + scores
		if (payload.drinking_game) {
			db.prepare(
				`INSERT INTO drinking_games (id, tournament_id, status, created_at)
				 VALUES (@id, @tournament_id, @status, @created_at)`
			).run(payload.drinking_game);
			const insertScore = db.prepare(
				`INSERT INTO drinking_scores (id, drinking_game_id, club_id, drink_count, updated_at)
				 VALUES (@id, @drinking_game_id, @club_id, @drink_count, @updated_at)`
			);
			for (const s of payload.drinking_scores) insertScore.run(s);
		}

		// Re-insert spectator config
		if (payload.spectator_config) {
			db.prepare(
				`INSERT INTO spectator_configs (tournament_id, layout, match_ids, updated_at)
				 VALUES (@tournament_id, @layout, @match_ids, @updated_at)`
			).run(payload.spectator_config);
		}
	});
	tx();
}

export function makeAutoLabel(prefix: string): string {
	const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
	return `${prefix} ${stamp}`;
}

export const __testing__ = { BACKUP_VERSION, randomUUID };
