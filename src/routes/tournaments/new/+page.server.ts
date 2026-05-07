import type { Actions } from './$types.js';
import { fail, redirect } from '@sveltejs/kit';
import { tournamentSchema } from '$lib/utils/validation.js';
import { tournamentRepo, drinkingGameRepo } from '$lib/server/db.js';

export const actions: Actions = {
	default: async ({ request }) => {
		const formData = await request.formData();
		const format = formData.get('format') as string;

		// Per-round legs override (knockout-only) — read sets_<roundkey> fields
		const KNOCKOUT_ROUNDS = ['Achtelfinale', 'Viertelfinale', 'Halbfinale', 'Finale'];
		const ROUND_KEYS: Record<string, string> = {
			Achtelfinale: 'sets_achtel',
			Viertelfinale: 'sets_viertel',
			Halbfinale: 'sets_halb',
			Finale: 'sets_final'
		};
		let round_sets_per_match: Record<string, number> | null = null;
		if (format === 'knockout') {
			const out: Record<string, number> = {};
			for (const r of KNOCKOUT_ROUNDS) {
				const v = Number(formData.get(ROUND_KEYS[r]));
				if (Number.isFinite(v) && v >= 1 && v <= 13) out[r] = v;
			}
			if (Object.keys(out).length > 0) round_sets_per_match = out;
		}

		const raw = {
			name: formData.get('name') as string,
			game_mode: formData.get('game_mode') as string,
			format,
			legs_per_set: Number(formData.get('legs_per_set')),
			sets_per_match: Number(formData.get('sets_per_match')),
			start_date: (formData.get('start_date') as string) || null,
			end_date: (formData.get('end_date') as string) || null,
			status: (formData.get('status') as string) || 'planned',
			organizer_name: (formData.get('organizer_name') as string) || null,
			organizer_contact: (formData.get('organizer_contact') as string) || null,
			organizer_note: (formData.get('organizer_note') as string) || null,
			track_players: formData.get('track_players') != null,
			round_sets_per_match,
			play_all_legs: formData.get('play_all_legs') != null,
			third_place_match: formData.get('third_place_match') != null
		};

		const result = tournamentSchema.safeParse(raw);
		if (!result.success) {
			const errors: Record<string, string> = {};
			for (const issue of result.error.issues) {
				const key = issue.path[0]?.toString();
				if (key) errors[key] = issue.message;
			}
			return fail(400, { errors, values: raw });
		}

		const tournament = await tournamentRepo.create({
			...result.data,
			organizer_name: raw.organizer_name,
			organizer_contact: raw.organizer_contact,
			organizer_note: raw.organizer_note,
			track_players: raw.track_players,
			round_sets_per_match,
			play_all_legs: raw.play_all_legs,
			third_place_match: raw.third_place_match
		});

		// Handle logo upload
		const logoFile = formData.get('organizer_logo') as File | null;
		if (logoFile && logoFile.size > 0) {
			const buffer = Buffer.from(await logoFile.arrayBuffer());
			await tournamentRepo.setLogoData(tournament.id, buffer, logoFile.type);
		}

		// Create drinking game if enabled
		const enableDrinkingGame = formData.get('enable_drinking_game');
		if (enableDrinkingGame) {
			await drinkingGameRepo.create(tournament.id);
		}

		throw redirect(303, `/tournaments/${tournament.id}`);
	}
};
