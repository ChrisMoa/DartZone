import type Database from 'better-sqlite3';
import type { Club } from '$lib/types/club.js';
import type { Player } from '$lib/types/club.js';
import type { Tournament, Match, Standing, DrinkingGame, DrinkingScore } from '$lib/types/league.js';
import type { DartThrow } from '$lib/types/game.js';
import type {
	ClubRepository,
	PlayerRepository,
	TournamentRepository,
	MatchRepository,
	StandingsService,
	AnimationAsset,
	AnimationAssetRepository,
	ThrowRepository,
	DrinkingGameRepository
} from './repository.js';

function generateId(): string {
	return crypto.randomUUID();
}

function now(): string {
	return new Date().toISOString();
}

// --- Club Repository ---

export class SqliteClubRepository implements ClubRepository {
	constructor(private db: Database.Database) {}

	private rowToClub(row: Record<string, unknown>): Club {
		return {
			id: row.id as string,
			name: row.name as string,
			short_name: row.short_name as string,
			crest_url: row.crest_url as string | null,
			has_crest: row.crest_data != null,
			primary_color: row.primary_color as string,
			secondary_color: row.secondary_color as string,
			contact_email: row.contact_email as string | null,
			created_at: row.created_at as string,
			updated_at: row.updated_at as string
		};
	}

	async getAll(): Promise<Club[]> {
		const rows = this.db
			.prepare('SELECT id, name, short_name, crest_url, crest_data IS NOT NULL as has_crest_flag, primary_color, secondary_color, contact_email, created_at, updated_at FROM clubs ORDER BY name')
			.all() as Array<Record<string, unknown>>;
		return rows.map((r) => ({
			id: r.id as string,
			name: r.name as string,
			short_name: r.short_name as string,
			crest_url: r.crest_url as string | null,
			has_crest: (r.has_crest_flag as number) === 1,
			primary_color: r.primary_color as string,
			secondary_color: r.secondary_color as string,
			contact_email: r.contact_email as string | null,
			created_at: r.created_at as string,
			updated_at: r.updated_at as string
		}));
	}

	async getById(id: string): Promise<Club | null> {
		const row = this.db
			.prepare('SELECT id, name, short_name, crest_url, crest_data IS NOT NULL as has_crest_flag, primary_color, secondary_color, contact_email, created_at, updated_at FROM clubs WHERE id = ?')
			.get(id) as Record<string, unknown> | undefined;
		if (!row) return null;
		return {
			id: row.id as string,
			name: row.name as string,
			short_name: row.short_name as string,
			crest_url: row.crest_url as string | null,
			has_crest: (row.has_crest_flag as number) === 1,
			primary_color: row.primary_color as string,
			secondary_color: row.secondary_color as string,
			contact_email: row.contact_email as string | null,
			created_at: row.created_at as string,
			updated_at: row.updated_at as string
		};
	}

	async create(data: Omit<Club, 'id' | 'created_at' | 'updated_at' | 'has_crest'>): Promise<Club> {
		const id = generateId();
		const ts = now();
		this.db
			.prepare(
				`INSERT INTO clubs (id, name, short_name, crest_url, primary_color, secondary_color, contact_email, created_at, updated_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
			)
			.run(id, data.name, data.short_name, data.crest_url, data.primary_color, data.secondary_color, data.contact_email, ts, ts);
		return {
			...data,
			id,
			has_crest: false,
			created_at: ts,
			updated_at: ts
		};
	}

	async update(
		id: string,
		data: Partial<Omit<Club, 'id' | 'created_at' | 'updated_at' | 'has_crest'>>
	): Promise<Club | null> {
		const existing = await this.getById(id);
		if (!existing) return null;
		const updated = { ...existing, ...data, updated_at: now() };
		this.db
			.prepare(
				`UPDATE clubs SET name = ?, short_name = ?, crest_url = ?,
				 primary_color = ?, secondary_color = ?,
				 contact_email = ?, updated_at = ? WHERE id = ?`
			)
			.run(updated.name, updated.short_name, updated.crest_url, updated.primary_color, updated.secondary_color, updated.contact_email, updated.updated_at, id);
		return updated;
	}

	async delete(id: string): Promise<boolean> {
		const result = this.db.prepare('DELETE FROM clubs WHERE id = ?').run(id);
		return result.changes > 0;
	}

	async search(query: string): Promise<Club[]> {
		const q = `%${query.toLowerCase()}%`;
		const rows = this.db
			.prepare(
				`SELECT id, name, short_name, crest_url, crest_data IS NOT NULL as has_crest_flag, primary_color, secondary_color, contact_email, created_at, updated_at
				 FROM clubs WHERE LOWER(name) LIKE ? OR LOWER(short_name) LIKE ? ORDER BY name`
			)
			.all(q, q) as Array<Record<string, unknown>>;
		return rows.map((r) => ({
			id: r.id as string,
			name: r.name as string,
			short_name: r.short_name as string,
			crest_url: r.crest_url as string | null,
			has_crest: (r.has_crest_flag as number) === 1,
			primary_color: r.primary_color as string,
			secondary_color: r.secondary_color as string,
			contact_email: r.contact_email as string | null,
			created_at: r.created_at as string,
			updated_at: r.updated_at as string
		}));
	}

	async getCrestData(id: string): Promise<{ data: Buffer; mime: string } | null> {
		const row = this.db
			.prepare('SELECT crest_data, crest_mime FROM clubs WHERE id = ?')
			.get(id) as { crest_data: Buffer | null; crest_mime: string | null } | undefined;
		if (!row || !row.crest_data || !row.crest_mime) return null;
		return { data: row.crest_data, mime: row.crest_mime };
	}

	async setCrestData(id: string, data: Buffer, mime: string): Promise<boolean> {
		const result = this.db
			.prepare('UPDATE clubs SET crest_data = ?, crest_mime = ?, updated_at = ? WHERE id = ?')
			.run(data, mime, now(), id);
		return result.changes > 0;
	}

	async removeCrestData(id: string): Promise<boolean> {
		const result = this.db
			.prepare('UPDATE clubs SET crest_data = NULL, crest_mime = NULL, updated_at = ? WHERE id = ?')
			.run(now(), id);
		return result.changes > 0;
	}
}

// --- Player Repository ---

export class SqlitePlayerRepository implements PlayerRepository {
	constructor(private db: Database.Database) {}

	async getAll(): Promise<Player[]> {
		return this.db.prepare('SELECT * FROM players ORDER BY last_name').all() as Player[];
	}

	async getByClubId(clubId: string): Promise<Player[]> {
		return this.db
			.prepare('SELECT * FROM players WHERE club_id = ? ORDER BY last_name')
			.all(clubId) as Player[];
	}

	async getById(id: string): Promise<Player | null> {
		return (this.db.prepare('SELECT * FROM players WHERE id = ?').get(id) as Player) ?? null;
	}

	async create(data: Omit<Player, 'id' | 'created_at'>): Promise<Player> {
		const player: Player = { ...data, id: generateId(), created_at: now() };
		this.db
			.prepare(
				`INSERT INTO players (id, club_id, first_name, last_name, nickname, created_at)
				 VALUES (@id, @club_id, @first_name, @last_name, @nickname, @created_at)`
			)
			.run(player);
		return player;
	}

	async update(
		id: string,
		data: Partial<Omit<Player, 'id' | 'created_at'>>
	): Promise<Player | null> {
		const existing = await this.getById(id);
		if (!existing) return null;
		const updated: Player = { ...existing, ...data };
		this.db
			.prepare(
				`UPDATE players SET club_id = @club_id, first_name = @first_name,
				 last_name = @last_name, nickname = @nickname WHERE id = @id`
			)
			.run(updated);
		return updated;
	}

	async delete(id: string): Promise<boolean> {
		const result = this.db.prepare('DELETE FROM players WHERE id = ?').run(id);
		return result.changes > 0;
	}
}

// --- Tournament Repository ---

const TOURNAMENT_COLUMNS = `id, name, game_mode, format, legs_per_set, sets_per_match,
	start_date, end_date, status, organizer_name, organizer_contact, organizer_note,
	track_players, round_sets_per_match, play_all_legs, third_place_match,
	(organizer_logo IS NOT NULL) as has_organizer_logo`;

interface TournamentRow {
	id: string;
	name: string;
	game_mode: string;
	format: string;
	legs_per_set: number;
	sets_per_match: number;
	start_date: string | null;
	end_date: string | null;
	status: string;
	organizer_name: string | null;
	organizer_contact: string | null;
	organizer_note: string | null;
	track_players: number;
	round_sets_per_match: string | null;
	play_all_legs: number;
	third_place_match: number;
	has_organizer_logo: number;
}

export class SqliteTournamentRepository implements TournamentRepository {
	constructor(private db: Database.Database) {}

	private rowToTournament(row: TournamentRow): Tournament {
		let round_sets_per_match: Record<string, number> | null = null;
		if (row.round_sets_per_match) {
			try {
				const parsed = JSON.parse(row.round_sets_per_match);
				if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
					const out: Record<string, number> = {};
					for (const [k, v] of Object.entries(parsed)) {
						if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = v;
					}
					if (Object.keys(out).length > 0) round_sets_per_match = out;
				}
			} catch {
				/* malformed JSON → treat as null */
			}
		}
		return {
			id: row.id,
			name: row.name,
			game_mode: row.game_mode as Tournament['game_mode'],
			format: row.format as Tournament['format'],
			legs_per_set: row.legs_per_set,
			sets_per_match: row.sets_per_match,
			start_date: row.start_date,
			end_date: row.end_date,
			status: row.status as Tournament['status'],
			organizer_name: row.organizer_name,
			has_organizer_logo: row.has_organizer_logo === 1,
			organizer_contact: row.organizer_contact,
			organizer_note: row.organizer_note,
			track_players: row.track_players === 1,
			round_sets_per_match,
			play_all_legs: row.play_all_legs === 1,
			third_place_match: row.third_place_match === 1
		};
	}

	async getAll(): Promise<Tournament[]> {
		const rows = this.db.prepare(`SELECT ${TOURNAMENT_COLUMNS} FROM tournaments ORDER BY name`).all() as TournamentRow[];
		return rows.map((r) => this.rowToTournament(r));
	}

	async getById(id: string): Promise<Tournament | null> {
		const row = this.db.prepare(`SELECT ${TOURNAMENT_COLUMNS} FROM tournaments WHERE id = ?`).get(id) as TournamentRow | undefined;
		if (!row) return null;
		return this.rowToTournament(row);
	}

	async getActive(): Promise<Tournament | null> {
		const row = this.db.prepare(`SELECT ${TOURNAMENT_COLUMNS} FROM tournaments WHERE status = 'running'`).get() as TournamentRow | undefined;
		if (!row) return null;
		return this.rowToTournament(row);
	}

	async create(data: Omit<Tournament, 'id' | 'has_organizer_logo'>): Promise<Tournament> {
		const id = generateId();
		this.db
			.prepare(
				`INSERT INTO tournaments (id, name, game_mode, format, legs_per_set, sets_per_match, start_date, end_date, status, organizer_name, organizer_contact, organizer_note, track_players, round_sets_per_match, play_all_legs, third_place_match)
				 VALUES (@id, @name, @game_mode, @format, @legs_per_set, @sets_per_match, @start_date, @end_date, @status, @organizer_name, @organizer_contact, @organizer_note, @track_players, @round_sets_per_match, @play_all_legs, @third_place_match)`
			)
			.run({
				id,
				name: data.name,
				game_mode: data.game_mode,
				format: data.format,
				legs_per_set: data.legs_per_set,
				sets_per_match: data.sets_per_match,
				start_date: data.start_date,
				end_date: data.end_date,
				status: data.status,
				organizer_name: data.organizer_name ?? null,
				organizer_contact: data.organizer_contact ?? null,
				organizer_note: data.organizer_note ?? null,
				track_players: data.track_players ? 1 : 0,
				round_sets_per_match: data.round_sets_per_match
					? JSON.stringify(data.round_sets_per_match)
					: null,
				play_all_legs: data.play_all_legs ? 1 : 0,
				third_place_match: data.third_place_match ? 1 : 0
			});
		return (await this.getById(id))!;
	}

	async update(id: string, data: Partial<Omit<Tournament, 'id' | 'has_organizer_logo'>>): Promise<Tournament | null> {
		const existing = await this.getById(id);
		if (!existing) return null;
		const updated = { ...existing, ...data };
		this.db
			.prepare(
				`UPDATE tournaments SET name = @name, game_mode = @game_mode, format = @format,
				 legs_per_set = @legs_per_set, sets_per_match = @sets_per_match,
				 start_date = @start_date, end_date = @end_date,
				 status = @status, organizer_name = @organizer_name,
				 organizer_contact = @organizer_contact, organizer_note = @organizer_note,
				 track_players = @track_players,
				 round_sets_per_match = @round_sets_per_match,
				 play_all_legs = @play_all_legs,
				 third_place_match = @third_place_match
				 WHERE id = @id`
			)
			.run({
				...updated,
				organizer_name: updated.organizer_name ?? null,
				organizer_contact: updated.organizer_contact ?? null,
				organizer_note: updated.organizer_note ?? null,
				track_players: updated.track_players ? 1 : 0,
				round_sets_per_match: updated.round_sets_per_match
					? JSON.stringify(updated.round_sets_per_match)
					: null,
				play_all_legs: updated.play_all_legs ? 1 : 0,
				third_place_match: updated.third_place_match ? 1 : 0
			});
		return this.getById(id);
	}

	async updateStatus(id: string, status: Tournament['status']): Promise<Tournament | null> {
		const existing = await this.getById(id);
		if (!existing) return null;
		this.db.prepare('UPDATE tournaments SET status = ? WHERE id = ?').run(status, id);
		return this.getById(id);
	}

	async delete(id: string): Promise<boolean> {
		const result = this.db.prepare('DELETE FROM tournaments WHERE id = ?').run(id);
		return result.changes > 0;
	}

	async getClubIds(tournamentId: string): Promise<string[]> {
		const rows = this.db
			.prepare('SELECT club_id FROM tournament_clubs WHERE tournament_id = ?')
			.all(tournamentId) as Array<{ club_id: string }>;
		return rows.map((r) => r.club_id);
	}

	async assignClub(tournamentId: string, clubId: string): Promise<void> {
		this.db
			.prepare('INSERT OR IGNORE INTO tournament_clubs (tournament_id, club_id) VALUES (?, ?)')
			.run(tournamentId, clubId);

		const games = this.db
			.prepare('SELECT id FROM drinking_games WHERE tournament_id = ?')
			.all(tournamentId) as Array<{ id: string }>;
		const insertScore = this.db.prepare(
			'INSERT OR IGNORE INTO drinking_scores (id, drinking_game_id, club_id, drink_count, updated_at) VALUES (?, ?, ?, 0, ?)'
		);
		const ts = now();
		for (const g of games) {
			insertScore.run(generateId(), g.id, clubId, ts);
		}
	}

	async removeClub(tournamentId: string, clubId: string): Promise<void> {
		this.db
			.prepare('DELETE FROM tournament_clubs WHERE tournament_id = ? AND club_id = ?')
			.run(tournamentId, clubId);
		this.db
			.prepare(
				`DELETE FROM drinking_scores
				 WHERE club_id = ?
				   AND drinking_game_id IN (SELECT id FROM drinking_games WHERE tournament_id = ?)`
			)
			.run(clubId, tournamentId);
	}

	async getLogoData(id: string): Promise<{ data: Buffer; mime: string } | null> {
		const row = this.db
			.prepare('SELECT organizer_logo, organizer_logo_mime FROM tournaments WHERE id = ?')
			.get(id) as { organizer_logo: Buffer | null; organizer_logo_mime: string | null } | undefined;
		if (!row?.organizer_logo || !row?.organizer_logo_mime) return null;
		return { data: row.organizer_logo, mime: row.organizer_logo_mime };
	}

	async setLogoData(id: string, data: Buffer, mime: string): Promise<boolean> {
		const result = this.db
			.prepare('UPDATE tournaments SET organizer_logo = ?, organizer_logo_mime = ? WHERE id = ?')
			.run(data, mime, id);
		return result.changes > 0;
	}
}

// --- Match Repository ---

interface MatchRow {
	id: string;
	tournament_id: string;
	home_club_id: string;
	away_club_id: string;
	round: string | null;
	scheduled_at: string | null;
	status: 'scheduled' | 'in_progress' | 'completed';
	home_legs_won: number;
	away_legs_won: number;
	completed_at: string | null;
}

export class SqliteMatchRepository implements MatchRepository {
	constructor(
		private db: Database.Database,
		private clubRepo: ClubRepository
	) {}

	private async rowToMatch(row: MatchRow): Promise<Match> {
		const homeClub = await this.clubRepo.getById(row.home_club_id);
		const awayClub = await this.clubRepo.getById(row.away_club_id);
		if (!homeClub || !awayClub) {
			throw new Error(`Club not found for match ${row.id}`);
		}
		return {
			id: row.id,
			tournament_id: row.tournament_id,
			home_club: homeClub,
			away_club: awayClub,
			round: row.round,
			scheduled_at: row.scheduled_at,
			status: row.status,
			home_legs_won: row.home_legs_won,
			away_legs_won: row.away_legs_won,
			completed_at: row.completed_at
		};
	}

	async getAll(): Promise<Match[]> {
		const rows = this.db.prepare('SELECT * FROM matches').all() as MatchRow[];
		return Promise.all(rows.map((r) => this.rowToMatch(r)));
	}

	async getByTournamentId(tournamentId: string): Promise<Match[]> {
		const rows = this.db
			.prepare('SELECT * FROM matches WHERE tournament_id = ?')
			.all(tournamentId) as MatchRow[];
		return Promise.all(rows.map((r) => this.rowToMatch(r)));
	}

	async getById(id: string): Promise<Match | null> {
		const row = this.db.prepare('SELECT * FROM matches WHERE id = ?').get(id) as
			| MatchRow
			| undefined;
		if (!row) return null;
		return this.rowToMatch(row);
	}

	async create(data: Omit<Match, 'id'>): Promise<Match> {
		const id = generateId();
		this.db
			.prepare(
				`INSERT INTO matches (id, tournament_id, home_club_id, away_club_id, round, scheduled_at, status, home_legs_won, away_legs_won, completed_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
			)
			.run(
				id,
				data.tournament_id,
				data.home_club.id,
				data.away_club.id,
				data.round,
				data.scheduled_at,
				data.status,
				data.home_legs_won,
				data.away_legs_won,
				data.completed_at
			);
		return { ...data, id };
	}

	async update(id: string, data: Partial<Omit<Match, 'id'>>): Promise<Match | null> {
		const existing = await this.getById(id);
		if (!existing) return null;
		const updated: Match = { ...existing, ...data };
		this.db
			.prepare(
				`UPDATE matches SET tournament_id = ?, home_club_id = ?, away_club_id = ?,
				 round = ?, scheduled_at = ?, status = ?, home_legs_won = ?, away_legs_won = ?, completed_at = ?
				 WHERE id = ?`
			)
			.run(
				updated.tournament_id,
				updated.home_club.id,
				updated.away_club.id,
				updated.round,
				updated.scheduled_at,
				updated.status,
				updated.home_legs_won,
				updated.away_legs_won,
				updated.completed_at,
				id
			);
		return updated;
	}

	async delete(id: string): Promise<boolean> {
		const result = this.db.prepare('DELETE FROM matches WHERE id = ?').run(id);
		return result.changes > 0;
	}
}

// --- Standings Service ---

export class SqliteStandingsService implements StandingsService {
	constructor(
		private matchRepo: MatchRepository,
		private tournamentRepo: TournamentRepository,
		private clubRepo: ClubRepository
	) {}

	async getByTournamentId(tournamentId: string): Promise<Standing[]> {
		return this.recalculate(tournamentId);
	}

	async recalculate(tournamentId: string): Promise<Standing[]> {
		const clubIds = await this.tournamentRepo.getClubIds(tournamentId);
		const matches = await this.matchRepo.getByTournamentId(tournamentId);
		const completedMatches = matches.filter((m) => m.status === 'completed');

		const standingsMap = new Map<string, Standing>();

		for (const clubId of clubIds) {
			const club = await this.clubRepo.getById(clubId);
			if (!club) continue;
			standingsMap.set(clubId, {
				tournament_id: tournamentId,
				club_id: clubId,
				club_name: club.name,
				short_name: club.short_name,
				crest_url: club.crest_url,
				has_crest: club.has_crest,
				played: 0,
				won: 0,
				drawn: 0,
				lost: 0,
				legs_for: 0,
				legs_against: 0,
				points: 0
			});
		}

		for (const match of completedMatches) {
			const home = standingsMap.get(match.home_club.id);
			const away = standingsMap.get(match.away_club.id);
			if (!home || !away) continue;

			home.played++;
			away.played++;
			home.legs_for += match.home_legs_won;
			home.legs_against += match.away_legs_won;
			away.legs_for += match.away_legs_won;
			away.legs_against += match.home_legs_won;

			if (match.home_legs_won > match.away_legs_won) {
				home.won++;
				home.points += 2;
				away.lost++;
			} else if (match.away_legs_won > match.home_legs_won) {
				away.won++;
				away.points += 2;
				home.lost++;
			} else {
				home.drawn++;
				away.drawn++;
				home.points += 1;
				away.points += 1;
			}
		}

		return [...standingsMap.values()].sort((a, b) => {
			if (b.points !== a.points) return b.points - a.points;
			const aDiff = a.legs_for - a.legs_against;
			const bDiff = b.legs_for - b.legs_against;
			if (bDiff !== aDiff) return bDiff - aDiff;
			return b.legs_for - a.legs_for;
		});
	}
}

// --- Animation Asset Repository ---

interface AnimationAssetRow {
	event: string;
	data: Buffer;
	mime: string;
	duration_ms: number;
	position: string;
	created_at: string;
}

export class SqliteAnimationAssetRepository implements AnimationAssetRepository {
	constructor(private db: Database.Database) {}

	private rowToAsset(row: AnimationAssetRow): AnimationAsset {
		return {
			event: row.event,
			mime: row.mime,
			duration_ms: row.duration_ms,
			position: row.position as AnimationAsset['position'],
			created_at: row.created_at
		};
	}

	async getAll(): Promise<AnimationAsset[]> {
		const rows = this.db
			.prepare('SELECT event, mime, duration_ms, position, created_at FROM animation_assets ORDER BY event')
			.all() as AnimationAssetRow[];
		return rows.map((r) => this.rowToAsset(r));
	}

	async getByEvent(event: string): Promise<AnimationAsset | null> {
		const row = this.db
			.prepare('SELECT event, mime, duration_ms, position, created_at FROM animation_assets WHERE event = ?')
			.get(event) as AnimationAssetRow | undefined;
		if (!row) return null;
		return this.rowToAsset(row);
	}

	async getData(event: string): Promise<{ data: Buffer; mime: string } | null> {
		const row = this.db
			.prepare('SELECT data, mime FROM animation_assets WHERE event = ?')
			.get(event) as { data: Buffer; mime: string } | undefined;
		if (!row) return null;
		return { data: row.data, mime: row.mime };
	}

	async upsert(event: string, data: Buffer, mime: string, duration_ms: number, position: string): Promise<AnimationAsset> {
		const ts = now();
		this.db
			.prepare(
				`INSERT INTO animation_assets (event, data, mime, duration_ms, position, created_at)
				 VALUES (?, ?, ?, ?, ?, ?)
				 ON CONFLICT(event) DO UPDATE SET data = excluded.data, mime = excluded.mime,
				 duration_ms = excluded.duration_ms, position = excluded.position, created_at = excluded.created_at`
			)
			.run(event, data, mime, duration_ms, position, ts);
		return { event, mime, duration_ms, position: position as AnimationAsset['position'], created_at: ts };
	}

	async delete(event: string): Promise<boolean> {
		const result = this.db.prepare('DELETE FROM animation_assets WHERE event = ?').run(event);
		return result.changes > 0;
	}
}

// --- Throw Repository ---

interface DartThrowRow {
	id: string;
	match_id: string;
	leg_number: number;
	player_id: string;
	turn_number: number;
	dart_number: number;
	sector: number;
	multiplier: number;
	score: number;
	remaining_score: number;
	is_bust: number;
	thrown_at: string;
}

export class SqliteThrowRepository implements ThrowRepository {
	constructor(private db: Database.Database) {}

	private rowToThrow(row: DartThrowRow): DartThrow {
		return {
			id: row.id,
			game_id: row.match_id,
			player_id: row.player_id,
			turn_number: row.turn_number,
			dart_number: row.dart_number as 1 | 2 | 3,
			sector: row.sector,
			multiplier: row.multiplier,
			score: row.score,
			remaining_score: row.remaining_score,
			is_bust: row.is_bust === 1,
			thrown_at: row.thrown_at
		} as DartThrow;
	}

	async saveBatch(throws: DartThrow[]): Promise<void> {
		if (throws.length === 0) return;

		const insert = this.db.prepare(
			`INSERT OR IGNORE INTO dart_throws (id, match_id, leg_number, player_id, turn_number, dart_number, sector, multiplier, score, remaining_score, is_bust, thrown_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		);

		const insertAll = this.db.transaction((items: DartThrow[]) => {
			for (const t of items) {
				insert.run(
					t.id ?? generateId(),
					t.game_id,
					(t as DartThrow & { leg_number?: number }).leg_number ?? 1,
					t.player_id,
					t.turn_number,
					t.dart_number,
					t.sector,
					t.multiplier,
					t.score,
					t.remaining_score,
					t.is_bust ? 1 : 0,
					t.thrown_at ?? now()
				);
			}
		});

		insertAll(throws);
	}

	async appendOne(t: DartThrow & { leg_number: number }): Promise<void> {
		this.db
			.prepare(
				`INSERT OR IGNORE INTO dart_throws
					(id, match_id, leg_number, player_id, turn_number, dart_number, sector, multiplier, score, remaining_score, is_bust, thrown_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
			)
			.run(
				t.id ?? generateId(),
				t.game_id,
				t.leg_number,
				t.player_id,
				t.turn_number,
				t.dart_number,
				t.sector,
				t.multiplier,
				t.score,
				t.remaining_score,
				t.is_bust ? 1 : 0,
				t.thrown_at ?? now()
			);
	}

	async deleteById(id: string): Promise<boolean> {
		const result = this.db.prepare('DELETE FROM dart_throws WHERE id = ?').run(id);
		return result.changes > 0;
	}

	async deleteByMatchAndLeg(matchId: string, legNumber: number): Promise<void> {
		this.db
			.prepare('DELETE FROM dart_throws WHERE match_id = ? AND leg_number = ?')
			.run(matchId, legNumber);
	}

	async getByMatch(matchId: string): Promise<DartThrow[]> {
		const rows = this.db
			.prepare('SELECT * FROM dart_throws WHERE match_id = ? ORDER BY leg_number, turn_number, dart_number')
			.all(matchId) as DartThrowRow[];
		return rows.map((r) => this.rowToThrow(r));
	}

	async getByPlayer(playerId: string): Promise<DartThrow[]> {
		const rows = this.db
			.prepare('SELECT * FROM dart_throws WHERE player_id = ? ORDER BY thrown_at, turn_number, dart_number')
			.all(playerId) as DartThrowRow[];
		return rows.map((r) => this.rowToThrow(r));
	}

	async getByMatchAndLeg(matchId: string, legNumber: number): Promise<DartThrow[]> {
		const rows = this.db
			.prepare('SELECT * FROM dart_throws WHERE match_id = ? AND leg_number = ? ORDER BY turn_number, dart_number')
			.all(matchId, legNumber) as DartThrowRow[];
		return rows.map((r) => this.rowToThrow(r));
	}
}

// --- Drinking Game Repository ---

interface DrinkingGameRow {
	id: string;
	tournament_id: string;
	status: string;
	created_at: string;
}

interface DrinkingScoreRow {
	id: string;
	drinking_game_id: string;
	club_id: string;
	club_name: string;
	short_name: string;
	has_crest_flag: number;
	primary_color: string;
	drink_count: number;
	updated_at: string;
}

export class SqliteDrinkingGameRepository implements DrinkingGameRepository {
	constructor(private db: Database.Database) {}

	async create(tournamentId: string): Promise<DrinkingGame> {
		const id = generateId();
		const ts = now();
		this.db
			.prepare('INSERT INTO drinking_games (id, tournament_id, status, created_at) VALUES (?, ?, ?, ?)')
			.run(id, tournamentId, 'running', ts);

		// Initialize scores for all clubs assigned to the tournament
		const clubRows = this.db
			.prepare('SELECT club_id FROM tournament_clubs WHERE tournament_id = ?')
			.all(tournamentId) as Array<{ club_id: string }>;

		const insertScore = this.db.prepare(
			'INSERT INTO drinking_scores (id, drinking_game_id, club_id, drink_count, updated_at) VALUES (?, ?, ?, 0, ?)'
		);

		for (const row of clubRows) {
			insertScore.run(generateId(), id, row.club_id, ts);
		}

		return { id, tournament_id: tournamentId, status: 'running', created_at: ts };
	}

	async getByTournament(tournamentId: string): Promise<DrinkingGame | null> {
		const row = this.db
			.prepare('SELECT * FROM drinking_games WHERE tournament_id = ?')
			.get(tournamentId) as DrinkingGameRow | undefined;
		if (!row) return null;
		return {
			id: row.id,
			tournament_id: row.tournament_id,
			status: row.status as DrinkingGame['status'],
			created_at: row.created_at
		};
	}

	async getScores(gameId: string): Promise<DrinkingScore[]> {
		const missing = this.db
			.prepare(
				`SELECT tc.club_id
				 FROM drinking_games dg
				 JOIN tournament_clubs tc ON tc.tournament_id = dg.tournament_id
				 LEFT JOIN drinking_scores ds
				   ON ds.drinking_game_id = dg.id AND ds.club_id = tc.club_id
				 WHERE dg.id = ? AND ds.id IS NULL`
			)
			.all(gameId) as Array<{ club_id: string }>;
		if (missing.length > 0) {
			const insertScore = this.db.prepare(
				'INSERT OR IGNORE INTO drinking_scores (id, drinking_game_id, club_id, drink_count, updated_at) VALUES (?, ?, ?, 0, ?)'
			);
			const ts = now();
			for (const m of missing) {
				insertScore.run(generateId(), gameId, m.club_id, ts);
			}
		}

		const rows = this.db
			.prepare(
				`SELECT ds.id, ds.drinking_game_id, ds.club_id, c.name as club_name,
				        c.short_name, (c.crest_data IS NOT NULL) as has_crest_flag,
				        c.primary_color, ds.drink_count, ds.updated_at
				 FROM drinking_scores ds
				 JOIN clubs c ON c.id = ds.club_id
				 WHERE ds.drinking_game_id = ?
				 ORDER BY ds.drink_count DESC, c.name ASC`
			)
			.all(gameId) as DrinkingScoreRow[];

		return rows.map((r) => ({
			id: r.id,
			drinking_game_id: r.drinking_game_id,
			club_id: r.club_id,
			club_name: r.club_name,
			short_name: r.short_name,
			has_crest: r.has_crest_flag === 1,
			primary_color: r.primary_color,
			drink_count: r.drink_count,
			updated_at: r.updated_at
		}));
	}

	private ensureScoreRow(gameId: string, clubId: string): void {
		this.db
			.prepare(
				'INSERT OR IGNORE INTO drinking_scores (id, drinking_game_id, club_id, drink_count, updated_at) VALUES (?, ?, ?, 0, ?)'
			)
			.run(generateId(), gameId, clubId, now());
	}

	async incrementDrink(gameId: string, clubId: string): Promise<void> {
		this.ensureScoreRow(gameId, clubId);
		this.db
			.prepare(
				'UPDATE drinking_scores SET drink_count = drink_count + 1, updated_at = ? WHERE drinking_game_id = ? AND club_id = ?'
			)
			.run(now(), gameId, clubId);
	}

	async decrementDrink(gameId: string, clubId: string): Promise<void> {
		this.ensureScoreRow(gameId, clubId);
		this.db
			.prepare(
				'UPDATE drinking_scores SET drink_count = MAX(0, drink_count - 1), updated_at = ? WHERE drinking_game_id = ? AND club_id = ?'
			)
			.run(now(), gameId, clubId);
	}

	async addDrinks(gameId: string, clubId: string, amount: number): Promise<void> {
		this.ensureScoreRow(gameId, clubId);
		this.db
			.prepare(
				'UPDATE drinking_scores SET drink_count = MAX(0, drink_count + ?), updated_at = ? WHERE drinking_game_id = ? AND club_id = ?'
			)
			.run(amount, now(), gameId, clubId);
	}

	async finish(gameId: string): Promise<void> {
		this.db.prepare("UPDATE drinking_games SET status = 'finished' WHERE id = ?").run(gameId);
	}
}
