<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import type { Match } from '$lib/types/league.js';
	import ClubCrest from '$lib/components/clubs/ClubCrest.svelte';

	interface Props {
		matches: Match[];
		tournamentId: string;
	}

	let { matches, tournamentId }: Props = $props();

	// --- Swap dialog state ---
	let swapSource = $state<Match | null>(null);
	let swapBusy = $state(false);
	let swapError = $state<string | null>(null);
	let longPressTimer: ReturnType<typeof setTimeout> | null = null;

	function canSwap(m: Match | null): boolean {
		return !!m && m.status === 'scheduled' && m.home_legs_won === 0 && m.away_legs_won === 0;
	}

	function openSwapDialog(m: Match) {
		if (!canSwap(m)) return;
		swapSource = m;
		swapError = null;
	}

	function closeSwapDialog() {
		swapSource = null;
		swapError = null;
		swapBusy = false;
	}

	function onContextMenu(e: MouseEvent, m: Match) {
		if (!canSwap(m)) return;
		e.preventDefault();
		openSwapDialog(m);
	}

	function onTouchStart(m: Match) {
		if (!canSwap(m)) return;
		longPressTimer = setTimeout(() => {
			openSwapDialog(m);
			longPressTimer = null;
		}, 600);
	}
	function cancelLongPress() {
		if (longPressTimer) {
			clearTimeout(longPressTimer);
			longPressTimer = null;
		}
	}

	const swapCandidates = $derived.by(() => {
		if (!swapSource) return [] as Match[];
		return matches.filter(
			(c) =>
				c.id !== swapSource!.id &&
				(c.round ?? null) === (swapSource!.round ?? null) &&
				canSwap(c)
		);
	});

	async function performSwap(target: Match) {
		if (!swapSource || swapBusy) return;
		swapBusy = true;
		swapError = null;
		try {
			const res = await fetch(`/api/tournaments/${tournamentId}/matches/swap`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ matchIdA: swapSource.id, matchIdB: target.id })
			});
			if (!res.ok) {
				const t = await res.text().catch(() => '');
				swapError = `Tausch fehlgeschlagen (${res.status}): ${t.slice(0, 200)}`;
				return;
			}
			closeSwapDialog();
			await invalidateAll();
		} catch (err) {
			swapError = err instanceof Error ? err.message : String(err);
		} finally {
			swapBusy = false;
		}
	}

	const ROUND_ORDER: Record<string, number> = {
		'Runde 1': 0,
		'Achtelfinale': 1,
		'Viertelfinale': 2,
		'Halbfinale': 3,
		'Spiel um Platz 3': 4,
		'Finale': 5
	};

	const ROUND_SEQUENCE = ['Runde 1', 'Achtelfinale', 'Viertelfinale', 'Halbfinale', 'Spiel um Platz 3', 'Finale'];

	interface BracketSlot {
		match: Match | null;
		roundName: string;
	}

	const bracketRounds = $derived.by((): { name: string; slots: BracketSlot[] }[] => {
		const byRound = new Map<string, Match[]>();
		for (const m of matches) {
			const round = m.round ?? 'Unbekannt';
			if (!byRound.has(round)) byRound.set(round, []);
			byRound.get(round)!.push(m);
		}

		const roundNames = [...byRound.keys()].sort(
			(a, b) => (ROUND_ORDER[a] ?? -1) - (ROUND_ORDER[b] ?? -1)
		);

		if (roundNames.length === 0) return [];

		const firstRoundName = roundNames[0];
		const firstRoundMatches = byRound.get(firstRoundName)!;
		const firstRoundIdx = ROUND_SEQUENCE.indexOf(firstRoundName);

		const finaleIdx = ROUND_SEQUENCE.indexOf('Finale');
		const startIdx = firstRoundIdx >= 0 ? firstRoundIdx : 0;

		const rounds: { name: string; slots: BracketSlot[] }[] = [];
		let slotsInRound = firstRoundMatches.length;

		for (let i = startIdx; i <= finaleIdx; i++) {
			const roundName = ROUND_SEQUENCE[i];
			const existingMatches = byRound.get(roundName) ?? [];

			const slots: BracketSlot[] = [];
			for (let s = 0; s < slotsInRound; s++) {
				slots.push({ match: existingMatches[s] ?? null, roundName });
			}

			rounds.push({ name: roundName, slots });
			slotsInRound = Math.max(1, Math.ceil(slotsInRound / 2));
		}

		return rounds;
	});

	function getWinnerId(match: Match): string | null {
		if (match.status !== 'completed') return null;
		return match.home_legs_won > match.away_legs_won
			? match.home_club.id
			: match.away_legs_won > match.home_legs_won
				? match.away_club.id
				: null;
	}

	const finaleWinner = $derived.by(() => {
		const finale = bracketRounds.at(-1)?.slots[0]?.match;
		if (!finale || finale.status !== 'completed') return null;
		const winnerId = getWinnerId(finale);
		if (!winnerId) return null;
		return winnerId === finale.home_club.id ? finale.home_club : finale.away_club;
	});
</script>

<div class="overflow-x-auto pb-2" data-testid="knockout-bracket">
	<div class="bracket">
		{#each bracketRounds as round, roundIdx}
			{@const isLastRound = roundIdx === bracketRounds.length - 1}
			{@const prevRoundName = roundIdx > 0 ? bracketRounds[roundIdx - 1].name : null}
			{@const isThirdPlace = round.name === 'Spiel um Platz 3'}
			{@const prevIsThirdPlace = prevRoundName === 'Spiel um Platz 3'}
			<div class="bracket-round" class:bracket-round--detached={isThirdPlace}>
				<div class="bracket-round-title">{round.name}</div>
				<div class="bracket-round-matches">
					{#each round.slots as slot, slotIdx}
						{@const match = slot.match}
						{@const winnerId = match ? getWinnerId(match) : null}
						{@const homeIsWinner = match && winnerId === match.home_club.id}
						{@const awayIsWinner = match && winnerId === match.away_club.id}
						{@const isOdd = slotIdx % 2 === 0}

						<div class="bracket-cell">
							<!-- in-connector from previous round (suppressed for 'Spiel um Platz 3'
								 and for the round directly after it, since 3rd-place is a sibling
								 not a feeder) -->
							{#if roundIdx > 0 && !isThirdPlace && !prevIsThirdPlace}
								<div class="bracket-conn-in"
									class:bracket-conn-in--winner={!!winnerId}
								></div>
							{/if}

							<!-- match card (fixed-size rectangle) -->
							<!-- svelte-ignore a11y_no_static_element_interactions -->
							<div
								class="bracket-card"
								class:bracket-card--scheduled={match?.status === 'scheduled'}
								class:bracket-card--live={match?.status === 'in_progress'}
								class:bracket-card--completed={match?.status === 'completed'}
								class:bracket-card--tbd={!match}
								class:bracket-card--swap-source={match && swapSource?.id === match.id}
								data-testid="bracket-match"
								oncontextmenu={match ? (e) => onContextMenu(e, match) : undefined}
								ontouchstart={match ? () => onTouchStart(match) : undefined}
								ontouchend={cancelLongPress}
								ontouchmove={cancelLongPress}
								ontouchcancel={cancelLongPress}
								title={canSwap(match) ? 'Rechtsklick / Lang-Druecken: mit anderem Spiel tauschen' : undefined}
							>
								{#if match}
									<!-- Home -->
									<div
										class="bracket-row"
										class:bracket-row--winner={homeIsWinner}
										class:bracket-row--loser={winnerId && !homeIsWinner}
									>
										<ClubCrest
											club_id={match.home_club.id}
											has_crest={match.home_club.has_crest}
											crest_url={match.home_club.crest_url}
											club_name={match.home_club.name}
											primary_color={match.home_club.primary_color}
											size={22}
										/>
										<span class="bracket-name">{match.home_club.short_name}</span>
										{#if homeIsWinner}<span class="bracket-pin">▶</span>{/if}
										<span class="bracket-score">{match.home_legs_won}</span>
									</div>

									<div class="bracket-vs">vs</div>

									<!-- Away -->
									<div
										class="bracket-row"
										class:bracket-row--winner={awayIsWinner}
										class:bracket-row--loser={winnerId && !awayIsWinner}
									>
										<ClubCrest
											club_id={match.away_club.id}
											has_crest={match.away_club.has_crest}
											crest_url={match.away_club.crest_url}
											club_name={match.away_club.name}
											primary_color={match.away_club.primary_color}
											size={22}
										/>
										<span class="bracket-name">{match.away_club.short_name}</span>
										{#if awayIsWinner}<span class="bracket-pin">▶</span>{/if}
										<span class="bracket-score">{match.away_legs_won}</span>
									</div>

									<!-- Status footer -->
									{#if match.status === 'in_progress'}
										<a
											href="/tournaments/{tournamentId}/matches/{match.id}/view"
											class="bracket-foot bracket-foot--live"
										>
											<span class="bracket-live-dot"></span>
											Live
										</a>
									{:else if match.status === 'scheduled'}
										<a
											href="/tournaments/{tournamentId}/matches/{match.id}/play"
											class="bracket-foot bracket-foot--scheduled"
										>Spielen</a>
									{:else if match.status === 'completed'}
										<div class="bracket-foot bracket-foot--done">Beendet</div>
									{/if}
								{:else}
									<!-- TBD -->
									<div class="bracket-row bracket-row--tbd">
										<span class="bracket-name">TBD</span>
									</div>
									<div class="bracket-vs">vs</div>
									<div class="bracket-row bracket-row--tbd">
										<span class="bracket-name">TBD</span>
									</div>
									<div class="bracket-foot bracket-foot--tbd">Wartet</div>
								{/if}
							</div>

							<!-- out-connector to next round (suppressed for 'Spiel um Platz 3') -->
							{#if !isLastRound && !isThirdPlace}
								<div class="bracket-conn-out"
									class:bracket-conn-out--winner={!!winnerId}
									class:bracket-conn-out--top={isOdd}
									class:bracket-conn-out--bot={!isOdd}
								></div>
							{/if}
						</div>
					{/each}
				</div>
			</div>
		{/each}

		<!-- Swap dialog -->
		{#if swapSource}
			<div class="modal modal-open" data-testid="swap-modal">
				<div class="modal-box max-w-md">
					<h3 class="font-bold text-lg">Spiel verschieben</h3>
					<p class="text-sm text-base-content/70 mt-1">
						<strong>{swapSource.home_club.short_name}</strong> vs
						<strong>{swapSource.away_club.short_name}</strong>
						<span class="text-base-content/50">({swapSource.round})</span>
					</p>
					<p class="text-sm text-base-content/60 mt-2">
						Mit welchem Spiel der gleichen Runde tauschen? Beide Match-IDs bleiben
						erhalten — nur die Vereins-Zuordnung wird vertauscht.
					</p>

					{#if swapError}
						<div class="alert alert-error text-sm mt-3" data-testid="swap-error">
							{swapError}
						</div>
					{/if}

					{#if swapCandidates.length === 0}
						<p class="mt-4 text-sm text-base-content/60 italic">
							Keine tauschbaren Spiele in dieser Runde gefunden
							(nur geplante Spiele ohne Spielstand sind moeglich).
						</p>
					{:else}
						<div class="flex flex-col gap-1.5 mt-3 max-h-72 overflow-y-auto">
							{#each swapCandidates as cand (cand.id)}
								<button
									class="btn btn-sm btn-outline btn-block justify-start"
									onclick={() => performSwap(cand)}
									disabled={swapBusy}
									data-testid="swap-target"
									data-match-id={cand.id}
								>
									{#if swapBusy}
										<span class="loading loading-spinner loading-xs"></span>
									{/if}
									<span class="font-semibold">{cand.home_club.short_name}</span>
									<span class="text-base-content/50">vs</span>
									<span class="font-semibold">{cand.away_club.short_name}</span>
								</button>
							{/each}
						</div>
					{/if}

					<div class="modal-action">
						<button class="btn btn-ghost btn-sm" onclick={closeSwapDialog}>
							Abbrechen
						</button>
					</div>
				</div>
				<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
				<div class="modal-backdrop" onclick={closeSwapDialog}></div>
			</div>
		{/if}

		{#if finaleWinner}
			<div class="bracket-round bracket-round--trophy">
				<div class="bracket-round-title">Sieger</div>
				<div class="bracket-round-matches">
					<div class="bracket-cell">
						<div class="bracket-conn-in bracket-conn-in--winner"></div>
						<div class="bracket-trophy" data-testid="bracket-winner">
							<span class="bracket-trophy-icon">🏆</span>
							<ClubCrest
								club_id={finaleWinner.id}
								has_crest={finaleWinner.has_crest}
								crest_url={finaleWinner.crest_url}
								club_name={finaleWinner.name}
								primary_color={finaleWinner.primary_color}
								size={48}
							/>
							<span class="bracket-trophy-name">{finaleWinner.name}</span>
						</div>
					</div>
				</div>
			</div>
		{/if}
	</div>
</div>

<style>
	.bracket {
		display: flex;
		gap: 0;
		padding: 0.5rem 0;
		min-width: max-content;
	}

	.bracket-round {
		display: flex;
		flex-direction: column;
		min-width: 220px;
	}

	.bracket-round--trophy {
		min-width: 200px;
	}

	.bracket-round-title {
		text-align: center;
		font-size: 0.75rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: color-mix(in oklch, var(--color-base-content) 55%, transparent);
		padding-bottom: 0.75rem;
	}

	.bracket-round-matches {
		display: flex;
		flex-direction: column;
		flex: 1;
		justify-content: space-around;
		gap: 0.5rem;
	}

	.bracket-cell {
		display: flex;
		align-items: center;
		flex: 1;
	}

	/* Connector geometry */
	.bracket-conn-in,
	.bracket-conn-out {
		width: 18px;
		min-width: 18px;
		align-self: stretch;
		position: relative;
	}

	.bracket-conn-in::before {
		content: '';
		position: absolute;
		right: 0;
		top: 50%;
		width: 100%;
		height: 0;
		border-top: 2px solid color-mix(in oklch, var(--color-base-content) 35%, transparent);
	}

	.bracket-conn-out::before {
		content: '';
		position: absolute;
		left: 0;
		top: 50%;
		width: 100%;
		height: 0;
		border-top: 2px solid color-mix(in oklch, var(--color-base-content) 35%, transparent);
	}

	.bracket-conn-out--top::after,
	.bracket-conn-out--bot::after {
		content: '';
		position: absolute;
		right: 0;
		width: 0;
		border-right: 2px solid color-mix(in oklch, var(--color-base-content) 35%, transparent);
	}

	.bracket-conn-out--top::after {
		top: 50%;
		bottom: -0.5rem;
	}

	.bracket-conn-out--bot::after {
		top: -0.5rem;
		bottom: 50%;
	}

	.bracket-conn-out--winner::before,
	.bracket-conn-in--winner::before {
		border-top-color: color-mix(in oklch, var(--color-primary) 75%, transparent);
		border-top-width: 2.5px;
	}

	.bracket-conn-out--winner::after {
		border-right-color: color-mix(in oklch, var(--color-primary) 75%, transparent);
		border-right-width: 2.5px;
	}

	/* The match card */
	.bracket-card {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 0.125rem;
		border: 2px solid color-mix(in oklch, var(--color-base-content) 40%, transparent);
		border-radius: 0.625rem;
		background: var(--color-base-100);
		padding: 0.5rem 0.625rem 0.375rem 0.625rem;
		min-width: 170px;
		min-height: 92px;
		position: relative;
		box-shadow: 0 1px 3px color-mix(in oklch, var(--color-base-content) 12%, transparent);
		transition: box-shadow 120ms ease, border-color 120ms ease;
	}

	.bracket-card--tbd {
		border-style: dashed;
		border-color: color-mix(in oklch, var(--color-base-content) 25%, transparent);
		background: var(--color-base-200);
		opacity: 0.75;
	}

	.bracket-card--scheduled {
		border-color: color-mix(in oklch, var(--color-info) 70%, transparent);
	}

	.bracket-card--scheduled {
		cursor: context-menu;
	}

	.bracket-card--swap-source {
		outline: 3px dashed var(--color-warning);
		outline-offset: 2px;
	}

	.bracket-card--live {
		border-color: var(--color-success);
		box-shadow:
			0 0 0 3px color-mix(in oklch, var(--color-success) 22%, transparent),
			0 1px 4px color-mix(in oklch, var(--color-success) 30%, transparent);
	}

	.bracket-card--completed {
		border-color: color-mix(in oklch, var(--color-primary) 70%, transparent);
		background: linear-gradient(
			180deg,
			var(--color-base-100) 0%,
			color-mix(in oklch, var(--color-primary) 10%, var(--color-base-100)) 100%
		);
	}

	.bracket-row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.25rem 0.375rem;
		border-radius: 0.375rem;
		font-size: 0.85rem;
	}

	.bracket-row--winner {
		font-weight: 800;
		color: var(--color-primary-content);
		background: var(--color-primary);
		box-shadow: inset 0 0 0 1px var(--color-primary);
	}

	.bracket-row--loser {
		color: color-mix(in oklch, var(--color-base-content) 50%, transparent);
	}

	.bracket-row--tbd {
		color: color-mix(in oklch, var(--color-base-content) 35%, transparent);
		min-height: 1.875rem;
	}

	.bracket-name {
		flex: 1;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		letter-spacing: 0.02em;
	}

	.bracket-pin {
		font-size: 0.65rem;
		opacity: 0.85;
	}

	.bracket-score {
		font-variant-numeric: tabular-nums;
		min-width: 1.25rem;
		text-align: right;
		font-weight: 700;
		font-size: 0.95rem;
	}

	.bracket-vs {
		text-align: center;
		font-size: 0.6rem;
		font-weight: 600;
		letter-spacing: 0.15em;
		color: color-mix(in oklch, var(--color-base-content) 35%, transparent);
		text-transform: uppercase;
	}

	.bracket-foot {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.375rem;
		text-align: center;
		font-size: 0.65rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		padding: 0.125rem 0;
		border-top: 1px dashed color-mix(in oklch, var(--color-base-content) 12%, transparent);
		margin-top: 0.125rem;
		text-decoration: none;
	}

	.bracket-foot--live {
		color: var(--color-success);
	}

	.bracket-foot--scheduled {
		color: var(--color-info);
	}

	.bracket-foot--scheduled:hover {
		text-decoration: underline;
	}

	.bracket-foot--done {
		color: color-mix(in oklch, var(--color-primary) 80%, transparent);
	}

	.bracket-foot--tbd {
		color: color-mix(in oklch, var(--color-base-content) 30%, transparent);
	}

	.bracket-live-dot {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 9999px;
		background: var(--color-success);
		box-shadow: 0 0 0 0 color-mix(in oklch, var(--color-success) 70%, transparent);
		animation: bracket-pulse 1.5s infinite;
	}

	@keyframes bracket-pulse {
		0% {
			box-shadow: 0 0 0 0 color-mix(in oklch, var(--color-success) 70%, transparent);
		}
		70% {
			box-shadow: 0 0 0 6px color-mix(in oklch, var(--color-success) 0%, transparent);
		}
		100% {
			box-shadow: 0 0 0 0 color-mix(in oklch, var(--color-success) 0%, transparent);
		}
	}

	.bracket-trophy {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
		padding: 1rem 0.75rem;
		border-radius: 0.75rem;
		background: linear-gradient(
			180deg,
			color-mix(in oklch, var(--color-primary) 20%, var(--color-base-100)) 0%,
			color-mix(in oklch, var(--color-primary) 8%, var(--color-base-100)) 100%
		);
		border: 1.5px solid color-mix(in oklch, var(--color-primary) 55%, transparent);
		flex: 1;
	}

	.bracket-trophy-icon {
		font-size: 1.75rem;
		filter: drop-shadow(0 0 8px color-mix(in oklch, var(--color-primary) 40%, transparent));
	}

	.bracket-trophy-name {
		font-weight: 700;
		font-size: 0.95rem;
		text-align: center;
		color: var(--color-base-content);
	}
</style>
