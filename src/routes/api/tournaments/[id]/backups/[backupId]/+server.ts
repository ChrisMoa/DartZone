import type { RequestHandler } from './$types.js';
import { error, json } from '@sveltejs/kit';
import { tournamentBackupRepo, tournamentRepo } from '$lib/server/db.js';

/**
 * DELETE /api/tournaments/[id]/backups/[backupId] → delete a single backup.
 */
export const DELETE: RequestHandler = async ({ params }) => {
	const tournament = await tournamentRepo.getById(params.id);
	if (!tournament) throw error(404, 'Turnier nicht gefunden');

	const backup = tournamentBackupRepo.get(params.backupId);
	if (!backup) throw error(404, 'Backup nicht gefunden');
	if (backup.tournament_id !== params.id) {
		throw error(400, 'Backup gehoert zu einem anderen Turnier');
	}

	tournamentBackupRepo.delete(params.backupId);
	return json({ success: true });
};
