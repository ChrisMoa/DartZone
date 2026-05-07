<script lang="ts">
	let { form } = $props();

	// Track format reactively so the per-round inputs only show for KO.
	let format = $state<'round_robin' | 'knockout'>(
		((form?.values?.format as string) ?? 'round_robin') as 'round_robin' | 'knockout'
	);
</script>

<div class="mx-auto max-w-lg">
	<h1 class="text-2xl font-bold mb-6">Neues Turnier</h1>

	<form method="POST" enctype="multipart/form-data" class="flex flex-col gap-4" data-testid="tournament-form">
		<div class="form-control">
			<label class="label" for="name">Name</label>
			<input
				type="text"
				id="name"
				name="name"
				class="input input-bordered w-full"
				class:input-error={form?.errors?.name}
				required
				placeholder="z.B. Fruehjahrscup 2026"
				data-testid="tournament-form-name"
			/>
			{#if form?.errors?.name}
				<span class="label text-error text-sm">{form.errors.name}</span>
			{/if}
		</div>

		<div class="flex gap-4">
			<div class="form-control flex-1">
				<label class="label" for="game_mode">Spielmodus</label>
				<select id="game_mode" name="game_mode" class="select select-bordered w-full" data-testid="tournament-form-mode">
					<option value="501">501</option>
					<option value="301">301</option>
					<option value="cricket">Cricket</option>
				</select>
			</div>
			<div class="form-control flex-1">
				<label class="label" for="format">Format</label>
				<select
					id="format"
					name="format"
					class="select select-bordered w-full"
					bind:value={format}
					data-testid="tournament-form-format"
				>
					<option value="round_robin">Jeder gegen Jeden</option>
					<option value="knockout">K.O.</option>
				</select>
			</div>
		</div>

		<div class="flex gap-4">
			<div class="form-control flex-1">
				<label class="label" for="legs_per_set">Legs pro Set</label>
				<input type="number" id="legs_per_set" name="legs_per_set" class="input input-bordered w-full" value="3" min="1" max="15" />
			</div>
			<div class="form-control flex-1">
				<label class="label" for="sets_per_match">
					Sets pro Match {#if format === 'knockout'}(Standard, kann pro Runde ueberschrieben werden){/if}
				</label>
				<input type="number" id="sets_per_match" name="sets_per_match" class="input input-bordered w-full" value="5" min="1" max="13" />
			</div>
		</div>

		{#if format === 'knockout'}
			<!-- 3rd place match -->
			<div class="form-control">
				<label class="label cursor-pointer justify-start gap-3">
					<input
						type="checkbox"
						name="third_place_match"
						class="checkbox checkbox-primary"
						checked
						data-testid="third-place-checkbox"
					/>
					<span>Spiel um Platz 3</span>
				</label>
				<span class="label text-sm text-base-content/60 -mt-2 ml-10">
					Die beiden Halbfinal-Verlierer spielen vor dem Finale gegeneinander
					um den 3. Platz.
				</span>
			</div>

			<div class="card bg-base-200 border border-base-300">
				<div class="card-body p-4">
					<h3 class="font-semibold text-sm mb-1">Best-of-N pro Runde</h3>
					<p class="text-xs text-base-content/60 mb-3">
						Standard ist 'Sets pro Match' oben. Hier kannst du jede Runde individuell anpassen
						(typisch: Achtel/Viertel kuerzer, Halb/Final laenger).
					</p>
					<div class="grid grid-cols-2 gap-3">
						<div class="form-control">
							<label class="label py-1" for="sets_achtel">Achtelfinale</label>
							<input
								type="number"
								id="sets_achtel"
								name="sets_achtel"
								class="input input-bordered input-sm w-full"
								value="3"
								min="1"
								max="13"
								data-testid="form-sets-achtel"
							/>
						</div>
						<div class="form-control">
							<label class="label py-1" for="sets_viertel">Viertelfinale</label>
							<input
								type="number"
								id="sets_viertel"
								name="sets_viertel"
								class="input input-bordered input-sm w-full"
								value="3"
								min="1"
								max="13"
								data-testid="form-sets-viertel"
							/>
						</div>
						<div class="form-control">
							<label class="label py-1" for="sets_halb">Halbfinale</label>
							<input
								type="number"
								id="sets_halb"
								name="sets_halb"
								class="input input-bordered input-sm w-full"
								value="5"
								min="1"
								max="13"
								data-testid="form-sets-halb"
							/>
						</div>
						<div class="form-control">
							<label class="label py-1" for="sets_final">Finale</label>
							<input
								type="number"
								id="sets_final"
								name="sets_final"
								class="input input-bordered input-sm w-full"
								value="5"
								min="1"
								max="13"
								data-testid="form-sets-final"
							/>
						</div>
					</div>
				</div>
			</div>
		{/if}

		<div class="form-control">
			<label class="label" for="start_date">Datum</label>
			<input type="date" id="start_date" name="start_date" class="input input-bordered w-full" />
		</div>

		<div class="form-control">
			<label class="label" for="status">Status</label>
			<select id="status" name="status" class="select select-bordered w-full" data-testid="tournament-form-status">
				<option value="planned">Geplant</option>
				<option value="running">Laufend</option>
			</select>
		</div>

		<!-- Organizer section (collapsible) -->
		<details class="collapse collapse-arrow bg-base-200">
			<summary class="collapse-title font-medium">Veranstalter (optional)</summary>
			<div class="collapse-content flex flex-col gap-3 pt-2">
				<div class="form-control">
					<label class="label" for="organizer_name">Name</label>
					<input
						type="text"
						id="organizer_name"
						name="organizer_name"
						class="input input-bordered w-full"
						placeholder="Dart Club Musterstadt"
						data-testid="organizer-name"
					/>
				</div>

				<div class="form-control">
					<label class="label" for="organizer_logo">Logo</label>
					<input
						type="file"
						id="organizer_logo"
						name="organizer_logo"
						accept="image/png,image/jpeg,image/svg+xml"
						class="file-input file-input-bordered w-full"
						data-testid="organizer-logo"
					/>
				</div>

				<div class="form-control">
					<label class="label" for="organizer_contact">Kontakt</label>
					<input
						type="text"
						id="organizer_contact"
						name="organizer_contact"
						class="input input-bordered w-full"
						placeholder="info@example.com"
						data-testid="organizer-contact"
					/>
				</div>

				<div class="form-control">
					<label class="label" for="organizer_note">Notiz</label>
					<textarea
						id="organizer_note"
						name="organizer_note"
						class="textarea textarea-bordered w-full"
						maxlength="300"
						rows="2"
						placeholder="Herzlich willkommen!"
						data-testid="organizer-note"
					></textarea>
				</div>
			</div>
		</details>

		<!-- Trinkwertung option -->
		<div class="form-control">
			<label class="label cursor-pointer justify-start gap-3">
				<input
					type="checkbox"
					name="enable_drinking_game"
					class="checkbox checkbox-primary"
					data-testid="drinking-game-checkbox"
				/>
				<span>Trinkwertung aktivieren</span>
			</label>
			<span class="label text-sm text-base-content/60 -mt-2 ml-10">
				Optionaler Trink-Wettbewerb zwischen den Teams
			</span>
		</div>

		<!-- Spielerstatistik / Team-Modus -->
		<div class="form-control">
			<label class="label cursor-pointer justify-start gap-3">
				<input
					type="checkbox"
					name="track_players"
					class="checkbox checkbox-primary"
					data-testid="track-players-checkbox"
				/>
				<span>Spieler einzeln verfolgen</span>
			</label>
			<span class="label text-sm text-base-content/60 -mt-2 ml-10">
				Standard: das gesamte Team spielt zusammen. Aktivieren, um pro
				Match einzelne Spieler auszuwaehlen und Spielerstatistiken zu fuehren.
			</span>
		</div>

		<!-- Always play all legs (no early-end on majority) -->
		<div class="form-control">
			<label class="label cursor-pointer justify-start gap-3">
				<input
					type="checkbox"
					name="play_all_legs"
					class="checkbox checkbox-primary"
					data-testid="play-all-legs-checkbox"
				/>
				<span>Alle Legs spielen (auch nach Entscheidung)</span>
			</label>
			<span class="label text-sm text-base-content/60 -mt-2 ml-10">
				Standard: das Match endet, sobald ein Verein die Mehrheit der Legs
				gewonnen hat (Best of 3 → bis 2:0/2:1, Best of 5 → bis 3:x).
				Aktivieren, um immer alle 3/5 Legs zu spielen — Sieger ist dann das
				Team mit den meisten Siegen am Ende.
			</span>
		</div>

		<div class="flex gap-2 justify-end mt-4">
			<a href="/tournaments" class="btn btn-ghost">Abbrechen</a>
			<button type="submit" class="btn btn-primary" data-testid="tournament-form-submit">Erstellen</button>
		</div>
	</form>
</div>
