<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import LeagueTable from '$lib/components/league/LeagueTable.svelte';
	import KnockoutBracket from '$lib/components/league/KnockoutBracket.svelte';
	import type { TournamentStatus, Tournament, Match, Standing, DrinkingGame } from '$lib/types/league.js';

	let { data } = $props();

	let tournament = $state<Tournament>(data.tournament);
	let standings = $state<Standing[]>(data.standings);
	let matches = $state<Match[]>(data.matches);
	let drinkingGame = $state<DrinkingGame | null>(data.drinkingGame);

	// --- Backups ---
	interface BackupSummary {
		id: string;
		tournament_id: string;
		label: string | null;
		created_at: string;
		size_bytes: number;
	}
	let backups = $state<BackupSummary[]>([]);
	let backupLabel = $state('');
	let backupBusy = $state(false);
	let backupError = $state<string | null>(null);
	let restoringBackupId = $state<string | null>(null);
	let backupsOpen = $state(false);

	async function loadBackups() {
		try {
			const res = await fetch(`/api/tournaments/${data.tournament.id}/backups`);
			if (!res.ok) return;
			const body = (await res.json()) as { backups: BackupSummary[] };
			backups = body.backups;
		} catch {
			/* ignore */
		}
	}

	async function createBackup() {
		if (backupBusy) return;
		backupBusy = true;
		backupError = null;
		try {
			const res = await fetch(`/api/tournaments/${data.tournament.id}/backups`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ label: backupLabel.trim() || null })
			});
			if (!res.ok) {
				backupError = `Backup fehlgeschlagen (${res.status})`;
				return;
			}
			backupLabel = '';
			await loadBackups();
		} catch (err) {
			backupError = err instanceof Error ? err.message : String(err);
		} finally {
			backupBusy = false;
		}
	}

	async function deleteBackup(id: string) {
		if (!confirm('Backup wirklich loeschen?')) return;
		try {
			await fetch(`/api/tournaments/${data.tournament.id}/backups/${id}`, {
				method: 'DELETE'
			});
			await loadBackups();
		} catch (err) {
			backupError = err instanceof Error ? err.message : String(err);
		}
	}

	async function restoreBackup(b: BackupSummary) {
		const stamp = new Date(b.created_at).toLocaleString('de-DE');
		const labelStr = b.label ? `'${b.label}' ` : '';
		if (
			!confirm(
				`Turnier auf Backup ${labelStr}vom ${stamp} zuruecksetzen?\n\n` +
					'Alle aktuellen Matches, Wuerfe und Trinkwertungs-Eintraege werden ' +
					'ueberschrieben. Ein Sicherheits-Backup des aktuellen Stands wird ' +
					'automatisch davor angelegt.'
			)
		) {
			return;
		}
		restoringBackupId = b.id;
		backupError = null;
		try {
			const res = await fetch(
				`/api/tournaments/${data.tournament.id}/backups/${b.id}/restore`,
				{ method: 'POST' }
			);
			if (!res.ok) {
				const t = await res.text().catch(() => '');
				backupError = `Wiederherstellung fehlgeschlagen (${res.status}): ${t.slice(0, 200)}`;
				return;
			}
			await loadBackups();
			await invalidateAll();
		} catch (err) {
			backupError = err instanceof Error ? err.message : String(err);
		} finally {
			restoringBackupId = null;
		}
	}

	function formatSize(n: number): string {
		if (n < 1024) return `${n} B`;
		if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
		return `${(n / (1024 * 1024)).toFixed(2)} MB`;
	}

	function formatStamp(iso: string): string {
		try {
			return new Date(iso).toLocaleString('de-DE', {
				day: '2-digit',
				month: '2-digit',
				year: 'numeric',
				hour: '2-digit',
				minute: '2-digit'
			});
		} catch {
			return iso;
		}
	}

	// --- Clone ---
	let cloning = $state(false);
	async function cloneTournament() {
		if (cloning) return;
		const defaultName = `${tournament.name} (Kopie)`;
		const name = prompt(
			'Name der Kopie eingeben:\n\n' +
				'Die Kopie uebernimmt alle Einstellungen, Vereine, Per-Runde-Konfiguration ' +
				'und das aktuelle Bracket-Design — Matches starten aber wieder bei 0:0. ' +
				'Wirft, Trinkwertungs-Eintraege und Spectator-Konfig werden NICHT kopiert.',
			defaultName
		);
		if (name === null) return;
		cloning = true;
		try {
			const res = await fetch(`/api/tournaments/${data.tournament.id}/clone`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ name: name.trim() || defaultName })
			});
			if (!res.ok) {
				alert(`Klonen fehlgeschlagen (${res.status})`);
				return;
			}
			const body = (await res.json()) as { tournament: { id: string } };
			window.location.href = `/tournaments/${body.tournament.id}`;
		} catch (err) {
			alert('Netzwerkfehler beim Klonen: ' + (err instanceof Error ? err.message : String(err)));
		} finally {
			cloning = false;
		}
	}

	$effect(() => {
		tournament = data.tournament;
		standings = data.standings;
		matches = data.matches;
		drinkingGame = data.drinkingGame;
	});

	const formatLabel = $derived(
		tournament.format === 'round_robin' ? 'Jeder gegen Jeden' : 'K.O.'
	);

	const STATUS_BADGE: Record<TournamentStatus, { label: string; class: string }> = {
		planned: { label: 'Geplant', class: 'badge-info' },
		running: { label: 'Laufend', class: 'badge-success' },
		finished: { label: 'Beendet', class: 'badge-neutral' },
		aborted: { label: 'Abgebrochen', class: 'badge-error' }
	};

	async function fetchLiveData() {
		try {
			const res = await fetch(`/api/tournaments/${data.tournament.id}/live`);
			if (res.ok) {
				const result = await res.json();
				tournament = result.tournament;
				standings = result.standings;
				matches = result.matches;
				drinkingGame = result.drinkingGame;
			}
		} catch {
			// ignore network errors during polling
		}
	}

	onMount(() => {
		loadBackups();
		const interval = setInterval(fetchLiveData, 2000);
		return () => clearInterval(interval);
	});
</script>

<div class="flex flex-col gap-6">
	<div class="flex flex-wrap items-center gap-3">
		<a href="/tournaments" class="btn btn-ghost btn-sm">Zurueck</a>
		<h1 class="text-2xl font-bold">{tournament.name}</h1>
		<span class="badge {STATUS_BADGE[tournament.status].class}" data-testid="tournament-status-badge">
			{STATUS_BADGE[tournament.status].label}
		</span>
		<button
			class="btn btn-sm btn-outline ml-auto"
			onclick={cloneTournament}
			disabled={cloning}
			title="Erstellt eine frische Kopie des Turniers (gleiche Vereine + Einstellungen, neue Spielergebnisse)"
			data-testid="clone-tournament-btn"
		>
			{#if cloning}
				<span class="loading loading-spinner loading-xs"></span>
			{/if}
			Klonen
		</button>
		<a
			href="/tournaments/{tournament.id}/matches"
			class="btn btn-sm btn-primary"
			data-testid="organizer-view-link"
		>
			Organisator-Ansicht
		</a>
	</div>

	<div class="text-sm text-base-content/60">
		{tournament.game_mode} &middot; {formatLabel} &middot;
		{tournament.legs_per_set} Legs/Set &middot; {tournament.sets_per_match} Sets/Match
	</div>

	<!-- Organizer card -->
	{#if tournament.organizer_name}
		<div class="card card-border bg-base-100 shadow-sm" data-testid="organizer-card">
			<div class="card-body p-4 flex-row items-center gap-4">
				{#if tournament.has_organizer_logo}
					<img
						src="/api/tournaments/{tournament.id}/logo"
						alt="Logo {tournament.organizer_name}"
						class="w-14 h-14 rounded-lg object-contain"
					/>
				{:else}
					<div class="w-14 h-14 rounded-lg bg-primary/10 flex items-center justify-center text-primary font-bold text-lg">
						{tournament.organizer_name.slice(0, 2).toUpperCase()}
					</div>
				{/if}
				<div class="flex flex-col gap-0.5">
					<span class="font-semibold">{tournament.organizer_name}</span>
					{#if tournament.organizer_contact}
						<span class="text-sm text-base-content/60">{tournament.organizer_contact}</span>
					{/if}
					{#if tournament.organizer_note}
						<span class="text-sm italic text-base-content/50">'{tournament.organizer_note}'</span>
					{/if}
				</div>
			</div>
		</div>
	{/if}

	<!-- Standings (round-robin) or Bracket (knockout) -->
	{#if tournament.format === 'round_robin'}
		<div class="card bg-base-100 shadow-sm">
			<div class="card-body">
				<h2 class="card-title">Tabelle</h2>
				{#if standings.length === 0}
					<p class="text-base-content/60">Noch keine Vereine zugeordnet.</p>
				{:else}
					<LeagueTable {standings} />
				{/if}
			</div>
		</div>
	{:else}
		<div class="card bg-base-100 shadow-sm">
			<div class="card-body">
				<h2 class="card-title">K.O.-Runde</h2>
				{#if matches.length === 0}
					<p class="text-base-content/60">Noch keine Spiele generiert.</p>
				{:else}
					<KnockoutBracket {matches} tournamentId={tournament.id} />
				{/if}
			</div>
		</div>
	{/if}

	<!-- Zuschauer-Multi-Ansicht -->
	<div class="card bg-base-100 shadow-sm" data-testid="spectator-card">
		<div class="card-body p-4 flex-row items-center justify-between flex-wrap gap-2">
			<div class="flex items-center gap-3">
				<span class="text-2xl">📺</span>
				<div>
					<h2 class="font-semibold">Zuschauer-Ansicht</h2>
					<span class="text-sm text-base-content/60">
						Live-Kacheln, Spielplan oder Trinkwertung in Vollbild
					</span>
				</div>
			</div>
			<div class="flex gap-2 flex-wrap justify-end">
				<a
					href="/tournaments/{tournament.id}/spectator"
					class="btn btn-primary btn-sm"
					data-testid="spectator-link"
				>
					Kacheln
				</a>
				<a
					href="/tournaments/{tournament.id}/spectator/overview"
					class="btn btn-outline btn-sm"
					data-testid="spectator-overview-link"
				>
					Spielplan
				</a>
				<a
					href="/tournaments/{tournament.id}/spectator/trinkwertung"
					class="btn btn-outline btn-sm"
					data-testid="spectator-trinkwertung-link"
				>
					🍺 Trinkwertung
				</a>
			</div>
		</div>
	</div>

	<!-- Statistik-Link -->
	<div class="card bg-base-100 shadow-sm" data-testid="stats-card">
		<div class="card-body p-4 flex-row items-center justify-between">
			<div class="flex items-center gap-3">
				<span class="text-2xl">📊</span>
				<div>
					<h2 class="font-semibold">Statistik</h2>
					<span class="text-sm text-base-content/60">
						{tournament.track_players ? 'Spielerwerte' : 'Teamwerte'} &middot; Schnitt, 180er, Finishes
					</span>
				</div>
			</div>
			<a
				href="/tournaments/{tournament.id}/stats"
				class="btn btn-primary btn-sm"
				data-testid="stats-link"
			>
				Anzeigen
			</a>
		</div>
	</div>

	<!-- Backups -->
	<div class="card bg-base-100 shadow-sm" data-testid="backups-card">
		<div class="card-body p-4">
			<button
				class="flex items-center justify-between w-full text-left"
				onclick={() => (backupsOpen = !backupsOpen)}
				data-testid="backups-toggle"
			>
				<div class="flex items-center gap-3">
					<span class="text-2xl">💾</span>
					<div>
						<h2 class="font-semibold">Backups</h2>
						<span class="text-sm text-base-content/60">
							{backups.length === 0
								? 'Noch keine Backups'
								: `${backups.length} Backup${backups.length === 1 ? '' : 's'} verfuegbar`}
						</span>
					</div>
				</div>
				<span class="text-base-content/50">{backupsOpen ? '▲' : '▼'}</span>
			</button>

			{#if backupsOpen}
				<div class="mt-4 flex flex-col gap-3" data-testid="backups-panel">
					<!-- Create backup -->
					<div class="flex gap-2 flex-wrap items-end">
						<div class="form-control flex-1 min-w-[12rem]">
							<label class="label py-1 text-xs" for="backup-label">Bezeichnung (optional)</label>
							<input
								id="backup-label"
								type="text"
								class="input input-bordered input-sm w-full"
								placeholder="z.B. nach Achtelfinale"
								bind:value={backupLabel}
								disabled={backupBusy}
								data-testid="backup-label-input"
							/>
						</div>
						<button
							class="btn btn-primary btn-sm"
							onclick={createBackup}
							disabled={backupBusy}
							data-testid="backup-create-btn"
						>
							{#if backupBusy}
								<span class="loading loading-spinner loading-xs"></span>
							{/if}
							Backup erstellen
						</button>
					</div>

					{#if backupError}
						<div class="alert alert-error text-sm" data-testid="backup-error">
							{backupError}
						</div>
					{/if}

					<!-- Backup list -->
					{#if backups.length === 0}
						<p class="text-sm text-base-content/60">
							Noch keine Backups. Ein Backup speichert den kompletten Stand
							(Spiele, Wuerfe, Trinkwertung, Konfiguration) und kann jederzeit
							wiederhergestellt werden.
						</p>
					{:else}
						<div class="flex flex-col gap-1 max-h-72 overflow-y-auto" data-testid="backup-list">
							{#each backups as b (b.id)}
								<div
									class="flex items-center gap-2 p-2 rounded border border-base-300 hover:bg-base-200/50 text-sm"
									data-testid="backup-row"
									data-backup-id={b.id}
								>
									<div class="flex-1 min-w-0">
										<div class="font-medium truncate">
											{b.label ?? '(ohne Bezeichnung)'}
										</div>
										<div class="text-xs text-base-content/60">
											{formatStamp(b.created_at)} · {formatSize(b.size_bytes)}
										</div>
									</div>
									<button
										class="btn btn-xs btn-outline btn-primary"
										onclick={() => restoreBackup(b)}
										disabled={restoringBackupId !== null}
										data-testid="backup-restore-btn"
									>
										{#if restoringBackupId === b.id}
											<span class="loading loading-spinner loading-xs"></span>
										{/if}
										Wiederherstellen
									</button>
									<button
										class="btn btn-xs btn-ghost text-error"
										onclick={() => deleteBackup(b.id)}
										title="Backup loeschen"
										aria-label="Backup loeschen"
										data-testid="backup-delete-btn"
									>
										✕
									</button>
								</div>
							{/each}
						</div>
					{/if}
				</div>
			{/if}
		</div>
	</div>

	<!-- Trinkwertung -->
	{#if drinkingGame}
		<div class="card bg-base-100 shadow-sm" data-testid="drinking-game-card">
			<div class="card-body p-4 flex-row items-center justify-between">
				<div class="flex items-center gap-3">
					<span class="text-2xl">🍺</span>
					<div>
						<h2 class="font-semibold">Trinkwertung</h2>
						<span class="text-sm text-base-content/60">
							{drinkingGame.status === 'running' ? 'Laufend' : 'Beendet'}
						</span>
					</div>
				</div>
				<a
					href="/tournaments/{tournament.id}/trinkwertung"
					class="btn btn-primary btn-sm"
					data-testid="drinking-game-link"
				>
					Anzeigen
				</a>
			</div>
		</div>
	{/if}
</div>
