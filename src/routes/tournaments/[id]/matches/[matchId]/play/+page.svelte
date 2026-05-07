<script lang="ts">
	import { browser } from '$app/environment';
	import Dartboard from '$lib/components/dartboard/Dartboard.svelte';
	import type { Quadrant } from '$lib/components/dartboard/Dartboard.svelte';
	import ScoreBoard from '$lib/components/scoring/ScoreBoard.svelte';
	import ScoreKeypad from '$lib/components/scoring/ScoreKeypad.svelte';
	import ThrowHistory from '$lib/components/scoring/ThrowHistory.svelte';
	import TurnIndicator from '$lib/components/scoring/TurnIndicator.svelte';
	import CheckoutHelper from '$lib/components/scoring/CheckoutHelper.svelte';
	import LegHistory from '$lib/components/scoring/LegHistory.svelte';
	import type { LegRecord } from '$lib/components/scoring/LegHistory.svelte';
	import AnimationOverlay from '$lib/components/animations/AnimationOverlay.svelte';
	import ClubCrest from '$lib/components/clubs/ClubCrest.svelte';
	import PlayerStatsCard from '$lib/components/scoring/PlayerStatsCard.svelte';
	import type { PlayerStats } from '$lib/components/scoring/PlayerStatsCard.svelte';
	import CricketScoreBoard from '$lib/components/scoring/CricketScoreBoard.svelte';
	import { deserialize } from '$app/forms';
	import { getContext } from 'svelte';
	import { createGameState, type GameStore, type GameSnapshot } from '$lib/stores/game.svelte.js';
	import { rebuildSnapshotFromThrows } from '$lib/utils/game-rebuild.js';
	import { getSetsPerMatch, getLegsToWin } from '$lib/utils/match-legs.js';
	import { createCricketGameState, type CricketGameStore } from '$lib/stores/cricket-game.svelte.js';
	import { createAnimationStore } from '$lib/stores/animation.svelte.js';
	import type { SettingsStore } from '$lib/stores/settings.svelte.js';
	import type { DartThrow, Multiplier, SectorValue } from '$lib/types/game.js';
	import { CRICKET_SEGMENTS } from '$lib/types/game.js';
	import type { Player } from '$lib/types/club.js';

	const settingsStore = getContext<SettingsStore>('settings');

	let { data } = $props();

	const persistKey = `dartzone-play-${data.match.id}`;

	function loadSnapshot(): GameSnapshot | null {
		if (!browser) return null;
		try {
			const raw = localStorage.getItem(persistKey);
			if (!raw) return null;
			return JSON.parse(raw) as GameSnapshot;
		} catch {
			return null;
		}
	}

	function clearSnapshot() {
		if (!browser) return;
		localStorage.removeItem(persistKey);
	}

	function persistSnapshot(g: GameStore) {
		if (!browser) return;
		try {
			localStorage.setItem(persistKey, JSON.stringify(g.toSnapshot()));
		} catch {
			/* quota exceeded etc. */
		}
	}

	let homePlayerIndex = $state(0);
	let awayPlayerIndex = $state(0);
	let legNumber = $state(data.match.home_legs_won + data.match.away_legs_won + 1);
	// Only treat as "started" if we have a local game — in_progress on server without local game means "needs resume"
	let matchStarted = $state(false);
	let matchCompleted = $state(data.match.status === 'completed');
	let homeLegsWon = $state(data.match.home_legs_won);
	let awayLegsWon = $state(data.match.away_legs_won);
	// Track whether the match was in_progress on server when page loaded (needs resume/reset UI)
	const needsResume = $derived(data.match.status === 'in_progress' && !matchStarted && !matchCompleted);
	let softCheckout = $state(settingsStore.settings.defaultSoftCheckout);

	let game = $state<GameStore | null>(null);
	let cricketGame = $state<CricketGameStore | null>(null);
	const isCricket = $derived(data.tournament.game_mode === 'cricket');
	const trackPlayers = $derived(data.tournament.track_players);
	// Unified accessor for the active game (either standard or cricket)
	const activeGame = $derived(isCricket ? cricketGame : game);
	const animations = createAnimationStore();

	// Input mode from settings
	type InputMode = 'dartboard' | 'keypad' | 'both';
	let inputMode = $state<InputMode>(settingsStore.settings.inputMode);

	function cycleInputMode() {
		const modes: InputMode[] = ['dartboard', 'keypad', 'both'];
		const idx = modes.indexOf(inputMode);
		inputMode = modes[(idx + 1) % modes.length];
		settingsStore.update('inputMode', inputMode);
	}

	// Quadrant zoom for mobile
	let activeQuadrant = $state<Quadrant>('full');
	let isMobile = $state(false);

	$effect(() => {
		if (!browser) return;
		const mq = window.matchMedia('(max-width: 499px)');
		isMobile = mq.matches;
		function onChange(e: MediaQueryListEvent) {
			isMobile = e.matches;
			if (!e.matches) activeQuadrant = 'full';
		}
		mq.addEventListener('change', onChange);
		return () => mq.removeEventListener('change', onChange);
	});

	const QUADRANTS: { id: Quadrant; label: string; sectors: string }[] = [
		{ id: 'top-left', label: '↖', sectors: '11/14/9/12/5' },
		{ id: 'top-right', label: '↗', sectors: '20/1/18/4/13' },
		{ id: 'bottom-left', label: '↙', sectors: '8/16/7/19/3' },
		{ id: 'bottom-right', label: '↘', sectors: '6/10/15/2/17' },
	];

	// Leg history tracking
	let completedLegs = $state<LegRecord[]>([]);

	function extractLegRecord(g: GameStore | CricketGameStore): LegRecord {
		const throws = g.throws;
		const winnerId = g.winner_player_id!;
		const winner = winnerId === g.home_player.id ? g.home_player : g.away_player;

		// Darts thrown by the winner
		const winnerThrows = throws.filter((t) => t.player_id === winnerId && !t.is_bust);
		const dartsThrown = throws.filter((t) => t.player_id === winnerId).length;

		// Highest turn score (sum of non-bust throws in a single turn for the winner)
		const turnMap = new Map<number, number>();
		for (const t of winnerThrows) {
			turnMap.set(t.turn_number, (turnMap.get(t.turn_number) ?? 0) + t.score);
		}
		const highestTurn = turnMap.size > 0 ? Math.max(...turnMap.values()) : 0;

		// Checkout score: score of the final throw
		const lastThrow = [...throws].reverse().find((t) => t.player_id === winnerId && !t.is_bust);
		const checkoutScore = lastThrow?.score ?? 0;

		return {
			legNumber: g.leg_number,
			winnerName: `${winner.first_name} ${winner.last_name}`,
			dartsThrown,
			highestTurn,
			checkoutScore
		};
	}

	// Best-of / match progress derived values (per-round override aware)
	const legsToWin = $derived(getLegsToWin(data.tournament, data.match.round));
	const totalLegs = $derived(getSetsPerMatch(data.tournament, data.match.round));
	const playAllLegs = $derived(!!data.tournament.play_all_legs);

	// "Match completed" once a side has won enough legs (default) or once
	// all legs have been played (play-all mode).
	function isMatchOver(home: number, away: number): boolean {
		if (playAllLegs) return home + away >= totalLegs;
		return home >= legsToWin || away >= legsToWin;
	}

	const bestOfText = $derived(`Best of ${totalLegs} Legs`);

	const progressText = $derived.by(() => {
		const homeNeeds = legsToWin - homeLegsWon;
		const awayNeeds = legsToWin - awayLegsWon;

		if (homeLegsWon === awayLegsWon) return 'Gleichstand';
		if (homeLegsWon > awayLegsWon) {
			if (homeNeeds === 1) return `${data.match.home_club.short_name}: Match Point!`;
			return `${data.match.home_club.short_name} führt — noch ${homeNeeds} Leg${homeNeeds !== 1 ? 's' : ''} zum Sieg`;
		}
		if (awayNeeds === 1) return `${data.match.away_club.short_name}: Match Point!`;
		return `${data.match.away_club.short_name} führt — noch ${awayNeeds} Leg${awayNeeds !== 1 ? 's' : ''} zum Sieg`;
	});

	const isMatchPoint = $derived(
		(legsToWin - homeLegsWon === 1) || (legsToWin - awayLegsWon === 1)
	);

	// Player stats for the selection screen
	let homeStats = $state<PlayerStats | null>(null);
	let awayStats = $state<PlayerStats | null>(null);
	let homeStatsLoading = $state(false);
	let awayStatsLoading = $state(false);

	async function fetchPlayerStats(playerId: string): Promise<PlayerStats | null> {
		try {
			const res = await fetch(`/api/players/${playerId}/stats`);
			if (!res.ok) return null;
			return await res.json();
		} catch {
			return null;
		}
	}

	$effect(() => {
		const player = data.homePlayers[homePlayerIndex];
		if (!player || matchStarted) return;
		homeStatsLoading = true;
		fetchPlayerStats(player.id).then((s) => {
			homeStats = s;
			homeStatsLoading = false;
		});
	});

	$effect(() => {
		const player = data.awayPlayers[awayPlayerIndex];
		if (!player || matchStarted) return;
		awayStatsLoading = true;
		fetchPlayerStats(player.id).then((s) => {
			awayStats = s;
			awayStatsLoading = false;
		});
	});

	$effect(() => {
		if (game && !isCricket) {
			game.setSoftCheckout(softCheckout);
		}
	});

	// On mount: try to restore in-progress game.
	// Priority: localStorage snapshot (same browser) → server-side throws (different device).
	$effect(() => {
		if (!browser) return;
		if (matchStarted || matchCompleted || isCricket) return;
		if (data.match.status !== 'in_progress') return;

		const expectedLeg = data.match.home_legs_won + data.match.away_legs_won + 1;
		const snap = loadSnapshot();

		if (snap && snap.leg_number === expectedLeg) {
			// Same-browser fast path
			const hi = data.homePlayers.findIndex(
				(p: typeof data.homePlayers[number]) => p.id === snap.home_player.id
			);
			const ai = data.awayPlayers.findIndex(
				(p: typeof data.awayPlayers[number]) => p.id === snap.away_player.id
			);
			if (hi >= 0) homePlayerIndex = hi;
			if (ai >= 0) awayPlayerIndex = ai;

			game = createGameState({
				match_id: data.match.id,
				leg_number: snap.leg_number,
				home_player: snap.home_player,
				away_player: snap.away_player,
				starting_score: snap.starting_score,
				softCheckout: snap.softCheckout,
				restore: {
					id: snap.id,
					home_remaining: snap.home_remaining,
					away_remaining: snap.away_remaining,
					current_player_id: snap.current_player_id,
					current_turn: snap.current_turn,
					current_dart: snap.current_dart,
					throws: snap.throws,
					status: snap.status,
					winner_player_id: snap.winner_player_id
				}
			});
			softCheckout = snap.softCheckout;
			legNumber = snap.leg_number;
			matchStarted = true;
			pushLiveState();
			return;
		}

		if (snap) {
			// Stale snapshot for a different leg — discard it and fall through to server fallback
			clearSnapshot();
		}

		// Cross-device fallback: rebuild from persisted throws
		(async () => {
			try {
				const res = await fetch(
					`/api/matches/${data.match.id}/throws?leg=${expectedLeg}`
				);
				if (!res.ok) return;
				const body = (await res.json()) as { throws: DartThrow[] };
				if (!Array.isArray(body.throws) || body.throws.length === 0) return;

				// Need known players for the rebuild. Look them up from the throws.
				const throwsByPlayerId = new Set(body.throws.map((t) => t.player_id));
				const homePlayer = data.homePlayers.find((p: typeof data.homePlayers[number]) =>
					throwsByPlayerId.has(p.id)
				);
				const awayPlayer = data.awayPlayers.find((p: typeof data.awayPlayers[number]) =>
					throwsByPlayerId.has(p.id)
				);
				if (!homePlayer || !awayPlayer) return;

				const hi = data.homePlayers.findIndex(
					(p: typeof data.homePlayers[number]) => p.id === homePlayer.id
				);
				const ai = data.awayPlayers.findIndex(
					(p: typeof data.awayPlayers[number]) => p.id === awayPlayer.id
				);
				if (hi >= 0) homePlayerIndex = hi;
				if (ai >= 0) awayPlayerIndex = ai;

				const rebuilt = rebuildSnapshotFromThrows({
					throws: body.throws,
					matchId: data.match.id,
					homePlayer,
					awayPlayer,
					startingScore,
					softCheckout,
					legNumber: expectedLeg
				});

				game = createGameState({
					match_id: data.match.id,
					leg_number: rebuilt.leg_number,
					home_player: rebuilt.home_player,
					away_player: rebuilt.away_player,
					starting_score: rebuilt.starting_score,
					softCheckout: rebuilt.softCheckout,
					restore: {
						id: rebuilt.id,
						home_remaining: rebuilt.home_remaining,
						away_remaining: rebuilt.away_remaining,
						current_player_id: rebuilt.current_player_id,
						current_turn: rebuilt.current_turn,
						current_dart: rebuilt.current_dart,
						throws: rebuilt.throws,
						status: rebuilt.status,
						winner_player_id: rebuilt.winner_player_id
					}
				});
				legNumber = rebuilt.leg_number;
				matchStarted = true;
				pushLiveState();
				persistSnapshot(game);
			} catch (err) {
				console.error('Failed to rebuild from server throws:', err);
			}
		})();
	});

	// Persist game snapshot whenever throws change
	$effect(() => {
		if (!game || !matchStarted) return;
		// Reactive deps — touch state we want to track
		// eslint-disable-next-line @typescript-eslint/no-unused-expressions
		game.throws.length;
		// eslint-disable-next-line @typescript-eslint/no-unused-expressions
		game.current_dart;
		// eslint-disable-next-line @typescript-eslint/no-unused-expressions
		game.current_turn;
		// eslint-disable-next-line @typescript-eslint/no-unused-expressions
		game.status;
		persistSnapshot(game);
	});

	// Clear persisted snapshot once the whole match is over
	$effect(() => {
		if (matchCompleted) clearSnapshot();
	});

	const startingScore = $derived(
		data.tournament.game_mode === '301' ? 301 : data.tournament.game_mode === 'cricket' ? 0 : 501
	);

	function playerLabel(player: Player, stats: PlayerStats | null): string {
		let label = `${player.first_name} ${player.last_name}`;
		if (player.nickname) label += ` (${player.nickname})`;
		if (stats?.average != null) {
			label += ` — ⌀ ${stats.average.toFixed(1)}`;
		} else {
			label += ' — keine Spiele';
		}
		return label;
	}

	let startError = $state<string | null>(null);
	let starting = $state(false);
	let resetting = $state(false);

	async function startGame() {
		const homePlayer = data.homePlayers[homePlayerIndex];
		const awayPlayer = data.awayPlayers[awayPlayerIndex];
		if (!homePlayer || !awayPlayer) return;
		if (starting) return;

		starting = true;
		startError = null;

		try {
			const response = await fetch('?/startGame', {
				method: 'POST',
				body: new FormData(),
				headers: { 'x-sveltekit-action': 'true' }
			});

			const raw = await response.text();
			const result = deserialize(raw) as
				| { type: 'success'; data?: { success: boolean; home_legs_won: number; away_legs_won: number } }
				| { type: 'failure'; data?: { error?: string } }
				| { type: 'redirect'; location: string }
				| { type: 'error'; error: { message?: string } };

			if (result.type === 'failure') {
				startError = result.data?.error ?? 'Spiel konnte nicht gestartet werden';
				return;
			}
			if (result.type === 'error') {
				startError = result.error?.message ?? 'Server-Fehler beim Starten';
				return;
			}
			if (result.type === 'redirect') {
				window.location.href = result.location;
				return;
			}

			// Use server-returned leg counts (handles resume case)
			if (result.data && result.data.home_legs_won != null) {
				homeLegsWon = result.data.home_legs_won;
				awayLegsWon = result.data.away_legs_won;
				legNumber = homeLegsWon + awayLegsWon + 1;
			}

			if (isCricket) {
				cricketGame = createCricketGameState({
					match_id: data.match.id,
					leg_number: legNumber,
					home_player: homePlayer,
					away_player: awayPlayer
				});
			} else {
				game = createGameState({
					match_id: data.match.id,
					leg_number: legNumber,
					home_player: homePlayer,
					away_player: awayPlayer,
					starting_score: startingScore,
					softCheckout
				});
			}
			matchStarted = true;
			pushLiveState();
		} catch (err) {
			console.error('Error starting game:', err);
			const msg = err instanceof Error ? err.message : String(err);
			startError = `Netzwerkfehler beim Starten: ${msg}`;
		} finally {
			starting = false;
		}
	}

	async function resetMatch() {
		if (resetting) return;
		resetting = true;
		startError = null;

		try {
			const response = await fetch('?/resetMatch', {
				method: 'POST',
				body: new FormData(),
				headers: { 'x-sveltekit-action': 'true' }
			});

			const result = await response.json();
			if (result?.type === 'failure') {
				startError = result?.data?.error ?? 'Zuruecksetzen fehlgeschlagen';
				return;
			}

			// Reset local state
			homeLegsWon = 0;
			awayLegsWon = 0;
			legNumber = 1;
			matchStarted = false;
			matchCompleted = false;
			game = null;
			cricketGame = null;
			completedLegs = [];
			// Force data refresh so needsResume becomes false
			data.match.status = 'scheduled';
			data.match.home_legs_won = 0;
			data.match.away_legs_won = 0;
			clearLiveState();
			clearSnapshot();
		} catch (err) {
			console.error('Error resetting match:', err);
			startError = 'Netzwerkfehler beim Zuruecksetzen';
		} finally {
			resetting = false;
		}
	}

	function pushLiveState() {
		const g = activeGame;
		if (!g) return;
		const lastThrow = g.throws[g.throws.length - 1] ?? null;
		const homeAvg = 'homeAverage' in g ? (g as GameStore).homeAverage : 0;
		const awayAvg = 'awayAverage' in g ? (g as GameStore).awayAverage : 0;
		const payload = {
			leg_number: g.leg_number,
			home_player_name: `${g.home_player.first_name} ${g.home_player.last_name}`,
			away_player_name: `${g.away_player.first_name} ${g.away_player.last_name}`,
			home_remaining: g.home_remaining,
			away_remaining: g.away_remaining,
			home_average: homeAvg,
			away_average: awayAvg,
			current_player_side: g.current_player_id === g.home_player.id ? 'home' : 'away',
			current_dart: g.current_dart,
			current_turn_throws: g.currentTurnThrows.map((t) => ({
				sector: t.sector,
				multiplier: t.multiplier,
				score: t.score,
				is_bust: t.is_bust
			})),
			last_throw_score: lastThrow?.score ?? null,
			status: g.status,
			game_mode: data.tournament.game_mode
		};
		fetch(`/api/matches/${data.match.id}/live`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(payload)
		})
			.then(async (res) => {
				if (!res.ok) {
					const txt = await res.text().catch(() => '');
					console.error('pushLiveState failed', res.status, txt);
				}
			})
			.catch((err) => console.error('pushLiveState network error', err));
	}

	// Heartbeat: keep live state warm so spectators self-heal across server restarts
	$effect(() => {
		if (!browser) return;
		if (!matchStarted || matchCompleted) return;
		const interval = setInterval(() => {
			pushLiveState();
		}, 5000);
		return () => clearInterval(interval);
	});

	function clearLiveState() {
		fetch(`/api/matches/${data.match.id}/live`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ clear: true })
		}).catch(() => {});
	}

	async function persistThrowToServer(t: DartThrow, legNum: number) {
		// Cricket game store creates DartThrow-shaped objects too; only standard
		// gets the durable per-throw store right now (cricket follow-up).
		if (isCricket) return;
		try {
			await fetch(`/api/matches/${data.match.id}/throws`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					id: t.id,
					player_id: t.player_id,
					turn_number: t.turn_number,
					dart_number: t.dart_number,
					sector: t.sector,
					multiplier: t.multiplier,
					score: t.score,
					remaining_score: t.remaining_score,
					is_bust: t.is_bust,
					thrown_at: t.thrown_at,
					leg_number: legNum
				})
			});
		} catch (err) {
			console.error('persistThrowToServer failed:', err);
		}
	}

	async function deleteThrowOnServer(throwId: string) {
		if (isCricket) return;
		try {
			await fetch(
				`/api/matches/${data.match.id}/throws?id=${encodeURIComponent(throwId)}`,
				{ method: 'DELETE' }
			);
		} catch (err) {
			console.error('deleteThrowOnServer failed:', err);
		}
	}

	function handleHit(event: { sector: SectorValue; multiplier: Multiplier; score: number }) {
		const g = activeGame;
		if (!g || g.status === 'completed') return;
		try {
			const dt = g.registerThrow(event.sector, event.multiplier);

			if (g.lastSpecialHit && settingsStore.isAnimationEnabled(g.lastSpecialHit)) {
				animations.trigger(g.lastSpecialHit);
			}
			pushLiveState();
			// Fire-and-forget durable persist so a different device can resume mid-leg
			if (dt && !isCricket) persistThrowToServer(dt, g.leg_number);
		} catch (err) {
			console.error('Error registering throw:', err);
		}
	}

	function handleMiss() {
		handleHit({ sector: 0 as SectorValue, multiplier: 0 as Multiplier, score: 0 });
	}

	function handleUndo() {
		const g = activeGame;
		if (!g) return;
		const removed = g.undoLastThrow();
		pushLiveState();
		if (removed?.id && !isCricket) deleteThrowOnServer(removed.id);
	}

	// Forfeit state
	let showForfeitDialog = $state(false);
	let forfeitStep = $state<'choose' | 'confirm-leg' | 'confirm-match'>('choose');
	let forfeitSaving = $state(false);

	function openForfeitDialog() {
		forfeitStep = 'choose';
		showForfeitDialog = true;
	}

	function closeForfeitDialog() {
		showForfeitDialog = false;
		forfeitStep = 'choose';
	}

	// The side that forfeits is the current player's side
	const forfeitSide = $derived(
		activeGame && activeGame.current_player_id === activeGame.home_player.id ? 'home' : 'away'
	);
	const opponentClubName = $derived(
		forfeitSide === 'home' ? data.match.away_club.name : data.match.home_club.name
	);

	async function handleForfeitLeg() {
		if (!activeGame || forfeitSaving) return;
		forfeitSaving = true;

		try {
			const formData = new FormData();
			formData.set('forfeit_side', forfeitSide!);

			const response = await fetch('?/forfeitLeg', {
				method: 'POST',
				body: formData,
				headers: { 'x-sveltekit-action': 'true' }
			});

			if (!response.ok) {
				console.error('Failed to forfeit leg:', response.status);
				return;
			}

			const result = await response.json();

			// Award leg to opponent
			if (forfeitSide === 'home') {
				awayLegsWon++;
			} else {
				homeLegsWon++;
			}

			closeForfeitDialog();

			// Check match completion
			if (result.data?.matchCompleted || isMatchOver(homeLegsWon, awayLegsWon)) {
				matchCompleted = true;
				return;
			}

			// Start next leg
			legNumber++;
			if (isCricket) {
				cricketGame = createCricketGameState({
					match_id: data.match.id,
					leg_number: legNumber,
					home_player: data.homePlayers[homePlayerIndex],
					away_player: data.awayPlayers[awayPlayerIndex]
				});
			} else {
				game = createGameState({
					match_id: data.match.id,
					leg_number: legNumber,
					home_player: data.homePlayers[homePlayerIndex],
					away_player: data.awayPlayers[awayPlayerIndex],
					starting_score: startingScore,
					softCheckout
				});
			}
			pushLiveState();
		} catch (err) {
			console.error('Error forfeiting leg:', err);
		} finally {
			forfeitSaving = false;
		}
	}

	async function handleConcedeMatch() {
		if (!activeGame || forfeitSaving) return;
		forfeitSaving = true;

		try {
			const formData = new FormData();
			formData.set('forfeit_side', forfeitSide!);

			const response = await fetch('?/concedeMatch', {
				method: 'POST',
				body: formData,
				headers: { 'x-sveltekit-action': 'true' }
			});

			if (!response.ok) {
				console.error('Failed to concede match:', response.status);
				return;
			}

			// Set final score
			if (forfeitSide === 'home') {
				awayLegsWon = legsToWin;
			} else {
				homeLegsWon = legsToWin;
			}

			closeForfeitDialog();
			matchCompleted = true;
		} catch (err) {
			console.error('Error conceding match:', err);
		} finally {
			forfeitSaving = false;
		}
	}

	let legSaving = $state(false);

	async function handleLegComplete() {
		const g = activeGame;
		if (!g || g.status !== 'completed' || !g.winner_player_id) return;
		if (legSaving) return;

		legSaving = true;
		const winnerSide = g.winner_player_id === g.home_player.id ? 'home' : 'away';

		// Capture leg record before resetting game state
		const legRecord = extractLegRecord(g);

		try {
			const formData = new FormData();
			formData.set('winner_side', winnerSide);
			// Optimistic-concurrency: tell the server what we believe legs are
			// before this completion. Mismatch → 409.
			formData.set('expected_home_legs_won', String(homeLegsWon));
			formData.set('expected_away_legs_won', String(awayLegsWon));

			// Serialize throws for persistence (map game_id → match_id)
			const throwsData = g.throws.map((t: DartThrow) => ({
				...t,
				game_id: data.match.id,
				leg_number: legNumber
			}));
			formData.set('throws', JSON.stringify(throwsData));

			const response = await fetch('?/completeLeg', {
				method: 'POST',
				body: formData,
				headers: { 'x-sveltekit-action': 'true' }
			});

			if (response.status === 409) {
				const raw = await response.text();
				let serverHome = homeLegsWon;
				let serverAway = awayLegsWon;
				try {
					const parsed = JSON.parse(raw);
					if (typeof parsed?.data === 'string') {
						const inner = JSON.parse(parsed.data);
						const data0 = Array.isArray(inner) ? inner[0] : inner;
						if (data0?.server_home_legs_won != null) serverHome = data0.server_home_legs_won;
						if (data0?.server_away_legs_won != null) serverAway = data0.server_away_legs_won;
					}
				} catch {
					/* keep defaults */
				}
				homeLegsWon = serverHome;
				awayLegsWon = serverAway;
				alert(
					`Konflikt: Server hat bereits ${serverHome}:${serverAway} gespeichert ` +
						`(vermutlich ein zweites Geraet). Lokaler Stand wurde angeglichen — bitte das Leg neu spielen oder die Seite neu laden.`
				);
				return;
			}

			if (!response.ok) {
				console.error('Failed to save leg result:', response.status);
				return;
			}

			completedLegs = [...completedLegs, legRecord];

			if (winnerSide === 'home') {
				homeLegsWon++;
			} else {
				awayLegsWon++;
			}

			// Check for match completion
			if (isMatchOver(homeLegsWon, awayLegsWon)) {
				matchCompleted = true;
				return;
			}

			// Start next leg
			legNumber++;
			if (isCricket) {
				cricketGame = createCricketGameState({
					match_id: data.match.id,
					leg_number: legNumber,
					home_player: data.homePlayers[homePlayerIndex],
					away_player: data.awayPlayers[awayPlayerIndex]
				});
			} else {
				game = createGameState({
					match_id: data.match.id,
					leg_number: legNumber,
					home_player: data.homePlayers[homePlayerIndex],
					away_player: data.awayPlayers[awayPlayerIndex],
					starting_score: startingScore,
					softCheckout
				});
			}
			pushLiveState();
		} catch (err) {
			console.error('Error saving leg result:', err);
		} finally {
			legSaving = false;
		}
	}
</script>

<div class="flex flex-col gap-4" data-testid="game-page">
	<div class="flex items-center gap-4 flex-wrap">
		<a href="/tournaments/{data.tournament.id}" class="btn btn-ghost btn-sm">Zurueck</a>
		<h1 class="text-xl font-bold flex-1">
			{data.match.home_club.short_name} vs {data.match.away_club.short_name}
		</h1>
		<a
			href="/tournaments/{data.tournament.id}/matches/{data.match.id}/view"
			target="_blank"
			rel="noopener"
			class="btn btn-outline btn-sm"
			data-testid="viewer-link"
		>
			Zuschauer-Ansicht
		</a>
		{#if matchStarted && !matchCompleted}
			<button
				class="btn btn-outline btn-error btn-sm"
				onclick={openForfeitDialog}
				data-testid="forfeit-btn"
			>
				Aufgeben
			</button>
		{/if}
	</div>

	<!-- Match Score Header -->
	<div class="flex flex-col items-center gap-1 p-4 bg-base-100 rounded-lg shadow-sm" data-testid="match-score-header">
		<div class="flex items-center justify-center gap-6 w-full">
			<div class="flex items-center gap-2">
				<ClubCrest
					club_id={data.match.home_club.id}
					has_crest={data.match.home_club.has_crest}
					crest_url={data.match.home_club.crest_url}
					club_name={data.match.home_club.name}
					primary_color={data.match.home_club.primary_color}
					size={40}
				/>
				<span class="font-bold">{data.match.home_club.short_name}</span>
			</div>
			<div class="text-3xl font-bold tabular-nums" data-testid="match-legs-score">
				{homeLegsWon} : {awayLegsWon}
			</div>
			<div class="flex items-center gap-2">
				<span class="font-bold">{data.match.away_club.short_name}</span>
				<ClubCrest
					club_id={data.match.away_club.id}
					has_crest={data.match.away_club.has_crest}
					crest_url={data.match.away_club.crest_url}
					club_name={data.match.away_club.name}
					primary_color={data.match.away_club.primary_color}
					size={40}
				/>
			</div>
		</div>

		<!-- Best-of indicator -->
		{#if matchStarted && !matchCompleted}
			<div class="flex flex-col items-center gap-1 mt-1" data-testid="best-of-indicator">
				<span class="text-xs text-base-content/50">{bestOfText}</span>
				{#if isMatchPoint}
					<span class="badge badge-warning animate-pulse font-semibold" data-testid="match-point-badge">
						{progressText}
					</span>
				{:else}
					<span class="text-xs text-base-content/60" data-testid="progress-text">{progressText}</span>
				{/if}
			</div>
		{/if}
	</div>

	{#if matchCompleted}
		<div class="card bg-success/10 border border-success/30 shadow-sm" data-testid="match-completed">
			<div class="card-body text-center">
				<h2 class="text-2xl font-bold">Spiel beendet!</h2>
				<p class="text-lg">
					{homeLegsWon > awayLegsWon ? data.match.home_club.name : data.match.away_club.name} gewinnt!
				</p>
				{#if completedLegs.length > 0}
					<div class="mt-4">
						<LegHistory legs={completedLegs} currentLegNumber={legNumber} />
					</div>
				{/if}
				<a href="/tournaments/{data.tournament.id}" class="btn btn-primary mt-4">Zum Turnier</a>
			</div>
		</div>
	{:else if needsResume}
		<!-- Resume / Reset UI for in_progress match without local game state -->
		<div class="card bg-warning/10 border border-warning/30 shadow-sm" data-testid="resume-match">
			<div class="card-body text-center">
				<h2 class="text-lg font-bold">Spiel unterbrochen</h2>
				<p class="text-sm text-base-content/70">
					Dieses Spiel wurde bereits gestartet (Leg {legNumber}, Stand: {homeLegsWon}:{awayLegsWon}).
					Du kannst es fortsetzen oder zuruecksetzen.
				</p>
				{#if startError}
					<div class="alert alert-error text-sm mt-2">{startError}</div>
				{/if}
				{#if trackPlayers}
					<div class="grid grid-cols-2 gap-4 mt-4">
						<div class="form-control">
							<label class="label text-sm" for="resume-home-player">Heim</label>
							<select id="resume-home-player" class="select select-bordered select-sm" bind:value={homePlayerIndex}>
								{#each data.homePlayers as player, i (player.id)}
									<option value={i}>{player.first_name} {player.last_name}</option>
								{/each}
							</select>
						</div>
						<div class="form-control">
							<label class="label text-sm" for="resume-away-player">Gast</label>
							<select id="resume-away-player" class="select select-bordered select-sm" bind:value={awayPlayerIndex}>
								{#each data.awayPlayers as player, i (player.id)}
									<option value={i}>{player.first_name} {player.last_name}</option>
								{/each}
							</select>
						</div>
					</div>
				{/if}
				<div class="flex gap-3 mt-4 justify-center">
					<button
						class="btn btn-primary"
						onclick={startGame}
						disabled={starting}
						data-testid="resume-game-btn"
					>
						{#if starting}
							<span class="loading loading-spinner loading-xs"></span>
						{/if}
						Fortsetzen (ab Leg {legNumber})
					</button>
					<button
						class="btn btn-outline btn-error"
						onclick={resetMatch}
						disabled={resetting}
						data-testid="reset-match-btn"
					>
						{#if resetting}
							<span class="loading loading-spinner loading-xs"></span>
						{/if}
						Zuruecksetzen
					</button>
				</div>
			</div>
		</div>
	{:else if !matchStarted}
		<!-- Player Selection -->
		<div class="card bg-base-100 shadow-sm" data-testid="player-selection">
			<div class="card-body">
				<h2 class="card-title">{trackPlayers ? 'Spieler waehlen' : 'Bereit zum Start'}</h2>
				{#if trackPlayers}
					<div class="grid grid-cols-2 gap-4">
						<div class="form-control">
							<label class="label text-sm" for="home-player">Heim</label>
							<select id="home-player" class="select select-bordered" bind:value={homePlayerIndex} data-testid="home-player-select">
								{#each data.homePlayers as player, i (player.id)}
									<option value={i}>{playerLabel(player, null)}</option>
								{/each}
							</select>
							{#if data.homePlayers[homePlayerIndex]}
								<div class="mt-2">
									<PlayerStatsCard
										player={data.homePlayers[homePlayerIndex]}
										clubName={data.match.home_club.name}
										stats={homeStats}
										loading={homeStatsLoading}
									/>
								</div>
							{/if}
						</div>
						<div class="form-control">
							<label class="label text-sm" for="away-player">Gast</label>
							<select id="away-player" class="select select-bordered" bind:value={awayPlayerIndex} data-testid="away-player-select">
								{#each data.awayPlayers as player, i (player.id)}
									<option value={i}>{playerLabel(player, null)}</option>
								{/each}
							</select>
							{#if data.awayPlayers[awayPlayerIndex]}
								<div class="mt-2">
									<PlayerStatsCard
										player={data.awayPlayers[awayPlayerIndex]}
										clubName={data.match.away_club.name}
										stats={awayStats}
										loading={awayStatsLoading}
									/>
								</div>
							{/if}
						</div>
					</div>
				{:else}
					<p class="text-base-content/70 text-sm">
						Team-Modus: das gesamte Team von <strong>{data.match.home_club.name}</strong>
						spielt gegen <strong>{data.match.away_club.name}</strong>.
						Spielerstatistiken werden nicht einzeln gefuehrt.
					</p>
				{/if}
				{#if !isCricket}
					<div class="form-control mt-4">
						<label class="label cursor-pointer justify-start gap-3">
							<input type="checkbox" class="checkbox checkbox-primary" bind:checked={softCheckout} data-testid="soft-checkout-toggle" />
							<div>
								<span class="label-text font-medium">Einfaches Checkout</span>
								<p class="text-xs text-base-content/60">Ueberwerfen erlaubt — kein exaktes Finish auf Doppel noetig</p>
							</div>
						</label>
					</div>
				{/if}
				{#if startError}
					<div class="alert alert-error text-sm" data-testid="start-error">
						{startError}
					</div>
				{/if}
				<button class="btn btn-primary mt-2" onclick={startGame} disabled={starting} data-testid="start-game-btn">
					{#if starting}
						<span class="loading loading-spinner loading-xs"></span>
					{/if}
					Spiel starten
				</button>
			</div>
		</div>
	{:else if activeGame}
		{@const g = activeGame}
		<!-- Animation Overlay -->
		<AnimationOverlay
			{animations}
			playerName={g.status === 'completed' ? `${g.currentPlayer.first_name} ${g.currentPlayer.last_name}` : ''}
		/>

		<!-- Active Game -->
		{#if isCricket && cricketGame}
			<CricketScoreBoard game={cricketGame} />
		{:else if game}
			<ScoreBoard
				{game}
				homeLabel={trackPlayers ? undefined : data.match.home_club.name}
				awayLabel={trackPlayers ? undefined : data.match.away_club.name}
			/>
		{/if}

		<TurnIndicator game={g} />

		<!-- Leg History -->
		<LegHistory legs={completedLegs} currentLegNumber={legNumber} />

		<div class="grid gap-4 lg:grid-cols-2">
			<div class="flex flex-col items-center gap-4">
				<!-- Input mode toggle -->
				<div class="flex items-center gap-2">
					<button
						class="btn btn-ghost btn-xs"
						onclick={cycleInputMode}
						title="Eingabemodus wechseln"
						aria-label="Eingabemodus wechseln"
						data-testid="input-mode-toggle"
					>
						{#if inputMode === 'dartboard'}
							<!-- Dartboard icon -->
							<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
								<circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" />
							</svg>
							<span class="text-xs">Dartboard</span>
						{:else if inputMode === 'keypad'}
							<!-- Keypad icon -->
							<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
								<rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 8h.01M12 8h.01M16 8h.01M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01" stroke-linecap="round" />
							</svg>
							<span class="text-xs">Tastatur</span>
						{:else}
							<!-- Both icon -->
							<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
								<circle cx="8" cy="12" r="5" /><rect x="14" y="8" width="8" height="8" rx="1" />
							</svg>
							<span class="text-xs">Beides</span>
						{/if}
					</button>
				</div>

				<!-- Quadrant zoom selector (mobile or manual toggle) -->
				{#if (inputMode === 'dartboard' || inputMode === 'both') && (isMobile || activeQuadrant !== 'full')}
					<div class="flex items-center gap-1" data-testid="quadrant-selector">
						<button
							class="btn btn-xs {activeQuadrant === 'full' ? 'btn-primary' : 'btn-ghost'}"
							onclick={() => (activeQuadrant = 'full')}
						>Voll</button>
						{#each QUADRANTS as q (q.id)}
							<button
								class="btn btn-xs {activeQuadrant === q.id ? 'btn-primary' : 'btn-outline'}"
								onclick={() => (activeQuadrant = q.id)}
								title={q.sectors}
							>{q.label}</button>
						{/each}
					</div>
				{/if}

				<!-- Dartboard (shown in dartboard or both mode) -->
				{#if inputMode === 'dartboard' || inputMode === 'both'}
					<Dartboard
						size={inputMode === 'both' ? 280 : isMobile ? Math.min(350, 300) : 350}
						disabled={g.status === 'completed'}
						quadrant={activeQuadrant}
						highlightSegments={isCricket ? [...CRICKET_SEGMENTS] : []}
						onhit={handleHit}
					/>
					<div class="flex items-center gap-2">
						<button
							class="btn btn-ghost btn-sm"
							onclick={handleMiss}
							disabled={g.status === 'completed'}
							data-testid="dartboard-miss-btn"
						>Miss (0)</button>
						<!-- Manual zoom toggle on non-mobile -->
						{#if !isMobile}
							<button
								class="btn btn-ghost btn-xs opacity-50 hover:opacity-100"
								onclick={() => (activeQuadrant = activeQuadrant === 'full' ? 'top-right' : 'full')}
								title="Zoom-Modus umschalten"
								aria-label="Zoom-Modus umschalten"
								data-testid="zoom-toggle"
							>
								<svg class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
									<circle cx="11" cy="11" r="8" /><path stroke-linecap="round" d="M21 21l-4.35-4.35M8 11h6M11 8v6" />
								</svg>
								<span class="text-xs">Zoom</span>
							</button>
						{/if}
					</div>
				{/if}

				<!-- Keypad (shown in keypad or both mode) -->
				{#if inputMode === 'keypad' || inputMode === 'both'}
					<div class="w-full max-w-sm">
						<ScoreKeypad
							disabled={g.status === 'completed'}
							onhit={handleHit}
						/>
					</div>
				{/if}

				<div class="flex flex-wrap items-center gap-2">
					<button
						class="btn btn-outline btn-sm"
						onclick={handleUndo}
						disabled={g.throws.length === 0}
						data-testid="undo-btn"
					>
						Rueckgaengig
					</button>
					{#if g.status === 'completed'}
						<button
							class="btn btn-primary btn-sm"
							onclick={handleLegComplete}
							disabled={legSaving}
							data-testid="next-leg-btn"
						>
							{#if legSaving}
								<span class="loading loading-spinner loading-xs"></span>
							{/if}
							Leg bestaetigen
						</button>
					{/if}
					{#if !isCricket}
						<label class="label cursor-pointer gap-2 ml-auto">
							<span class="label-text text-xs">Einfaches Checkout</span>
							<input type="checkbox" class="toggle toggle-primary toggle-sm" bind:checked={softCheckout} data-testid="soft-checkout-toggle" />
						</label>
					{/if}
				</div>
			</div>

			<div class="flex flex-col gap-4">
				{#if !isCricket && settingsStore.settings.showCheckoutHelper}
					<CheckoutHelper remaining={g.currentRemaining} checkoutRoutes={g.checkoutRoutes} />
				{/if}
				<ThrowHistory throws={g.throws} currentTurnThrows={g.currentTurnThrows} />
			</div>
		</div>
	{/if}

	<!-- Forfeit Dialog -->
	{#if showForfeitDialog}
		<div class="modal modal-open" data-testid="forfeit-dialog">
			<div class="modal-box">
				{#if forfeitStep === 'choose'}
					<h3 class="font-bold text-lg">Aufgeben</h3>
					<p class="py-4 text-base-content/70">Was moechtest du aufgeben?</p>
					<div class="flex flex-col gap-3">
						<button
							class="btn btn-outline btn-warning"
							onclick={() => (forfeitStep = 'confirm-leg')}
							data-testid="forfeit-leg-option"
						>
							Leg aufgeben
						</button>
						<button
							class="btn btn-outline btn-error"
							onclick={() => (forfeitStep = 'confirm-match')}
							data-testid="forfeit-match-option"
						>
							Match aufgeben
						</button>
					</div>
					<div class="modal-action">
						<button class="btn btn-ghost" onclick={closeForfeitDialog}>Abbrechen</button>
					</div>

				{:else if forfeitStep === 'confirm-leg'}
					<h3 class="font-bold text-lg text-warning">Leg aufgeben?</h3>
					<p class="py-4">
						Leg {legNumber} wird <strong>{opponentClubName}</strong> zugesprochen.
						Das Spiel geht weiter.
					</p>
					<div class="modal-action">
						<button class="btn btn-ghost" onclick={() => (forfeitStep = 'choose')}>Zurueck</button>
						<button
							class="btn btn-warning"
							onclick={handleForfeitLeg}
							disabled={forfeitSaving}
							data-testid="forfeit-leg-confirm"
						>
							{#if forfeitSaving}
								<span class="loading loading-spinner loading-xs"></span>
							{/if}
							Leg aufgeben
						</button>
					</div>

				{:else if forfeitStep === 'confirm-match'}
					<h3 class="font-bold text-lg text-error">Match aufgeben?</h3>
					<div class="py-4 flex flex-col gap-2">
						<p>
							Das gesamte Match wird <strong>{opponentClubName}</strong> zugesprochen.
						</p>
						<p>Alle verbleibenden Legs werden gewertet.</p>
						<p class="text-error text-sm font-medium">Diese Aktion kann nicht rueckgaengig gemacht werden.</p>
					</div>
					<div class="modal-action">
						<button class="btn btn-ghost" onclick={() => (forfeitStep = 'choose')}>Zurueck</button>
						<button
							class="btn btn-error"
							onclick={handleConcedeMatch}
							disabled={forfeitSaving}
							data-testid="forfeit-match-confirm"
						>
							{#if forfeitSaving}
								<span class="loading loading-spinner loading-xs"></span>
							{/if}
							Match aufgeben
						</button>
					</div>
				{/if}
			</div>
			<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
			<div class="modal-backdrop" onclick={closeForfeitDialog}></div>
		</div>
	{/if}
</div>
