import { useMemo, useState } from 'react';
import { apiRequest, terminateMatch } from '../api';

function resolveNextBatters({
  strikerId,
  nonStrikerId,
  runsCompleted = 0,
  isBoundary = false,
  isLegalDelivery = true,
  legalBallsInOverBefore = 0,
  dismissal = null,
}) {
  let striker = strikerId;
  let nonStriker = nonStrikerId;

  const swapEnds = () => {
    [striker, nonStriker] = [nonStriker, striker];
  };

  if (!isBoundary && runsCompleted % 2 === 1) {
    swapEnds();
  }

  if (dismissal && dismissal.incomingBatterId) {
    if (dismissal.type === 'caught') {
      const surviving =
        String(strikerId) === String(dismissal.outBatterId) ? nonStrikerId : strikerId;
      striker = dismissal.incomingBatterId;
      nonStriker = surviving;
    } else if (String(dismissal.outBatterId) === String(striker)) {
      striker = dismissal.incomingBatterId;
    } else if (String(dismissal.outBatterId) === String(nonStriker)) {
      nonStriker = dismissal.incomingBatterId;
    }
  }

  const overCompleted = isLegalDelivery && legalBallsInOverBefore + 1 === 6;
  if (overCompleted) {
    swapEnds();
  }

  return { strikerId: striker, nonStrikerId: nonStriker, overCompleted };
}

export default function ScorerConsole({ matchState, players = [], onStateUpdate }) {
  const match = matchState?.match || matchState || null;
  const matchId = match?.id ?? matchState?.matchId ?? null;

  const [strikerId, setStrikerId] = useState(
    matchState?.strikerId ?? matchState?.striker_id ?? ''
  );
  const [nonStrikerId, setNonStrikerId] = useState(
    matchState?.nonStrikerId ?? matchState?.non_striker_id ?? ''
  );
  const [bowlerId, setBowlerId] = useState(
    matchState?.bowlerId ?? matchState?.bowler_id ?? ''
  );
  const [legalBallsInOver, setLegalBallsInOver] = useState(
    Number(matchState?.legalBallsInOver ?? matchState?.balls_in_over ?? 0) % 6
  );
  const [dismissalType, setDismissalType] = useState('caught');
  const [incomingBatterId, setIncomingBatterId] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const playerMap = useMemo(() => {
    const map = new Map();
    for (const p of players) {
      map.set(String(p.id), p.name || p.full_name || `Player ${p.id}`);
    }
    return map;
  }, [players]);

  const activeStriker = strikerId || matchState?.strikerId || matchState?.striker_id || '';
  const activeNonStriker =
    nonStrikerId || matchState?.nonStrikerId || matchState?.non_striker_id || '';
  const activeBowler = bowlerId || matchState?.bowlerId || matchState?.bowler_id || '';

  function handleManualSwap() {
    setStrikerId(activeNonStriker);
    setNonStrikerId(activeStriker);
  }

  async function recordDelivery({
    runs = 0,
    isBoundary = false,
    extraType = null,
    isWicket = false,
  }) {
    if (!matchId) {
      setStatusMsg('Select or create a match first.');
      return;
    }

    const isLegalDelivery = extraType !== 'wide' && extraType !== 'no_ball';
    const next = resolveNextBatters({
      strikerId: activeStriker,
      nonStrikerId: activeNonStriker,
      runsCompleted: runs,
      isBoundary,
      isLegalDelivery,
      legalBallsInOverBefore: legalBallsInOver,
      dismissal: isWicket
        ? {
            type: dismissalType,
            outBatterId: activeStriker,
            incomingBatterId: incomingBatterId || null,
          }
        : null,
    });

    setBusy(true);
    setStatusMsg('');
    try {
      const updated = await apiRequest(`/api/matches/${matchId}/balls`, {
        method: 'POST',
        body: JSON.stringify({
          strikerId: activeStriker || null,
          nonStrikerId: activeNonStriker || null,
          bowlerId: activeBowler || null,
          runs,
          isBoundary,
          extraType,
          isLegalDelivery,
          isWicket,
          dismissalType: isWicket ? dismissalType : null,
          incomingBatterId: isWicket ? incomingBatterId || null : null,
          nextStrikerId: next.strikerId || null,
          nextNonStrikerId: next.nonStrikerId || null,
          overCompleted: next.overCompleted,
        }),
      });

      setStrikerId(next.strikerId);
      setNonStrikerId(next.nonStrikerId);
      setLegalBallsInOver(
        isLegalDelivery ? (next.overCompleted ? 0 : legalBallsInOver + 1) : legalBallsInOver
      );
      if (isWicket) setIncomingBatterId('');
      if (updated) onStateUpdate?.(updated);
      setStatusMsg(next.overCompleted ? 'Over complete — strike swapped.' : 'Ball recorded.');
    } catch (err) {
      setStatusMsg(err.message || 'Could not record ball.');
    } finally {
      setBusy(false);
    }
  }

  async function handleTerminateMatch() {
    if (!matchId) return;
    const confirmed = window.confirm(
      'Terminate this match and permanently delete its ball-by-ball history?'
    );
    if (!confirmed) return;

    setBusy(true);
    setStatusMsg('');
    try {
      await terminateMatch(matchId);
      setStrikerId('');
      setNonStrikerId('');
      setBowlerId('');
      setLegalBallsInOver(0);
      onStateUpdate?.(null);
      setStatusMsg('Match terminated and history deleted.');
    } catch (err) {
      setStatusMsg(err.message || 'Could not terminate match.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 rounded-lg border border-slate-700 bg-slate-900/70 p-4 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Scorer Console</h2>
          <p className="text-xs text-slate-400">
            {match?.title || (matchId ? `Match #${matchId}` : 'No active match selected')} • Balls in over: {legalBallsInOver}/6
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleManualSwap}
            disabled={busy}
            className="rounded border border-slate-600 px-3 py-1.5 text-xs font-medium hover:bg-slate-800 disabled:opacity-50"
          >
            Swap Strike
          </button>
          <button
            type="button"
            onClick={handleTerminateMatch}
            disabled={busy || !matchId}
            className="rounded bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
          >
            Terminate Match
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-xs text-slate-300">
          Striker *
          <select
            value={activeStriker}
            onChange={(e) => setStrikerId(e.target.value)}
            className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm"
          >
            <option value="">Select striker</option>
            {players.map((p) => (
              <option key={p.id} value={p.id}>
                {playerMap.get(String(p.id))}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs text-slate-300">
          Non-Striker
          <select
            value={activeNonStriker}
            onChange={(e) => setNonStrikerId(e.target.value)}
            className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm"
          >
            <option value="">Select non-striker</option>
            {players.map((p) => (
              <option key={p.id} value={p.id}>
                {playerMap.get(String(p.id))}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs text-slate-300">
          Bowler
          <select
            value={activeBowler}
            onChange={(e) => setBowlerId(e.target.value)}
            className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm"
          >
            <option value="">Select bowler</option>
            {players.map((p) => (
              <option key={p.id} value={p.id}>
                {playerMap.get(String(p.id))}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        {[0, 1, 2, 3].map((r) => (
          <button
            key={r}
            type="button"
            disabled={busy}
            onClick={() => recordDelivery({ runs: r })}
            className="rounded bg-slate-800 px-3 py-1.5 text-sm font-medium hover:bg-slate-700 disabled:opacity-50"
          >
            {r}
          </button>
        ))}
        <button
          type="button"
          disabled={busy}
          onClick={() => recordDelivery({ runs: 4, isBoundary: true })}
          className="rounded bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-50"
        >
          4
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => recordDelivery({ runs: 6, isBoundary: true })}
          className="rounded bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          6
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => recordDelivery({ runs: 0, extraType: 'wide' })}
          className="rounded bg-amber-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-500 disabled:opacity-50"
        >
          Wide
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => recordDelivery({ runs: 0, extraType: 'no_ball' })}
          className="rounded bg-amber-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-600 disabled:opacity-50"
        >
          No Ball
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={dismissalType}
          onChange={(e) => setDismissalType(e.target.value)}
          className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs"
        >
          <option value="caught">Caught</option>
          <option value="bowled">Bowled</option>
          <option value="lbw">LBW</option>
          <option value="stumped">Stumped</option>
          <option value="run_out">Run Out</option>
        </select>
        <select
          value={incomingBatterId}
          onChange={(e) => setIncomingBatterId(e.target.value)}
          className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs"
        >
          <option value="">Incoming batter</option>
          {players.map((p) => (
            <option key={p.id} value={p.id}>
              {playerMap.get(String(p.id))}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={busy}
          onClick={() => recordDelivery({ runs: 0, isWicket: true })}
          className="rounded bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-500 disabled:opacity-50"
        >
          Wicket
        </button>
      </div>

      {statusMsg && <p className="text-xs text-slate-300">{statusMsg}</p>}
    </section>
  );
}