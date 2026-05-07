import type Database from 'better-sqlite3';
import { randomUUID } from 'crypto';

export interface BackupSummary {
	id: string;
	tournament_id: string;
	label: string | null;
	created_at: string;
	size_bytes: number;
}

interface BackupRow {
	id: string;
	tournament_id: string;
	label: string | null;
	created_at: string;
	payload: string;
}

/**
 * Per-tournament snapshot for manual backup/restore. The payload is an
 * opaque JSON blob versioned by the writer; the repository here only handles
 * persistence — encoding and restore semantics live in tournament-backup-service.
 */
export class SqliteTournamentBackupRepository {
	constructor(private db: Database.Database) {}

	create(tournamentId: string, payload: string, label: string | null): BackupSummary {
		const id = randomUUID();
		const created_at = new Date().toISOString();
		this.db
			.prepare(
				`INSERT INTO tournament_backups (id, tournament_id, label, created_at, payload)
				 VALUES (?, ?, ?, ?, ?)`
			)
			.run(id, tournamentId, label, created_at, payload);
		return {
			id,
			tournament_id: tournamentId,
			label,
			created_at,
			size_bytes: Buffer.byteLength(payload, 'utf8')
		};
	}

	list(tournamentId: string): BackupSummary[] {
		const rows = this.db
			.prepare(
				`SELECT id, tournament_id, label, created_at, length(payload) as size_bytes
				 FROM tournament_backups
				 WHERE tournament_id = ?
				 ORDER BY created_at DESC`
			)
			.all(tournamentId) as Array<BackupSummary>;
		return rows;
	}

	get(id: string): BackupRow | null {
		const row = this.db
			.prepare(
				`SELECT id, tournament_id, label, created_at, payload
				 FROM tournament_backups
				 WHERE id = ?`
			)
			.get(id) as BackupRow | undefined;
		return row ?? null;
	}

	delete(id: string): boolean {
		const result = this.db.prepare('DELETE FROM tournament_backups WHERE id = ?').run(id);
		return result.changes > 0;
	}
}
