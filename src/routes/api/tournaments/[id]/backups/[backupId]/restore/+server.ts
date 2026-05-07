import type { RequestHandler } from './$types.js';
import { error, json } from '@sveltejs/kit';
import { rawDb, tournamentBackupRepo, tournamentRepo } from '$lib/server/db.js';
import {
	captureTournamentSnapshot,
	restoreTournamentSnapshot,
	makeAutoLabel,
	type BackupPayload
} from '$lib/server/tournament-backup-service.js';

/**
 * POST /api/tournaments/[id]/backups/[backupId]/restore
 *
 * Restores the tournament's state to the chosen backup. To make the
 * destructive operation reversible, an automatic safety backup of the
 * *current* state is captured first ("Vor Wiederherstellung …").
 */
export const POST: RequestHandler = async ({ params }) => {
	const tournament = await tournamentRepo.getById(params.id);
	if (!tournament) throw error(404, 'Turnier nicht gefunden');

	const backup = tournamentBackupRepo.get(params.backupId);
	if (!backup) throw error(404, 'Backup nicht gefunden');
	if (backup.tournament_id !== params.id) {
		throw error(400, 'Backup gehoert zu einem anderen Turnier');
	}

	let payload: BackupPayload;
	try {
		payload = JSON.parse(backup.payload) as BackupPayload;
	} catch {
		throw error(500, 'Backup-Payload ist beschaedigt');
	}

	// Safety net: snapshot current state before overwriting it.
	const safetySnapshot = captureTournamentSnapshot(rawDb, params.id);
	const safety = tournamentBackupRepo.create(
		params.id,
		JSON.stringify(safetySnapshot),
		makeAutoLabel('Vor Wiederherstellung')
	);

	try {
		restoreTournamentSnapshot(rawDb, params.id, payload);
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		throw error(400, `Wiederherstellung fehlgeschlagen: ${msg}`);
	}

	return json({ success: true, restored_from: backup.id, safety_backup: safety });
};
