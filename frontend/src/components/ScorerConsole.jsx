import { useEffect, useState } from 'react';
import { apiRequest, getCreatorToken, isAdminLoggedIn, removeCreatorToken } from '../api.js';

export default function ScorerConsole({
  matchState,
  players,
  onStateUpdate,
  onMatchTerminated,
  onOpenViewer
}) {
  const [strikerId, setStrikerId] = useState('');
  const [nonStrikerId, setNonStrikerId] = useState('');
  const [bowlerId, setBowlerId] = useState('');
  const [extraType, setExtraType] = useState('NONE');
  const [extraRuns, setExtraRuns] = useState(0);
  const [wicketType, setWicketType] = useState('Caught');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [showBatterModal, setShowBatterModal] = useState(false);
  const [showBowlerModal, setShowBowlerModal] = useState(false);

  const match = matchState?.match;
  const currentInnings = matchState?.currentInnings;
  const activeCrease = matchState?.activeCrease;
  const meta = matchState?.inningsMeta || {};
  const isFreeHit = Boolean(meta.isFreeHit);
  const creatorToken = match ? getCreatorToken(match.id) : null;

  const dismissedIds = new Set((meta.dismissedPlayerIds || []).map(Number));
  const bowlerBalls = meta.bowlerLegalBalls || {};
  const maxBowlerBalls = (meta.maxOversPerBowler || 0) * 6;
  const lastOverBowlerId = meta.lastOverBowlerId ? Number(meta.lastOverBowlerId) : null;

  useEffect(() => {
    if (isFreeHit) {
      setWicketType('Run Out');
    }
  }, [isFreeHit]);

  useEffect(() => {
    if (!activeCrease) return;
    if (activeCrease.strikerId) setStrikerId(String(activeCrease.strikerId));
    if (activeCrease.nonStrikerId) setNonStrikerId(String(activeCrease.nonStrikerId));
    if (activeCrease.bowlerId && !activeCrease.overCompleted) {
      setBowlerId(String(activeCrease.bowlerId));
    }
  }, [
    activeCrease?.strikerId,
    activeCrease?.nonStrikerId,
    activeCrease?.bowlerId,
    activeCrease?.overCompleted
  ]);

  useEffect(() => {
    if (meta.isCompleted) {
      setShowBatterModal(false);
      setShowBowlerModal(false);
      return;
    }
    if (meta.needsNextBatter) setShowBatterModal(true);
    if (meta.needsNextBowler) setShowBowlerModal(true);
  }, [meta.isCompleted, meta.needsNextBatter, meta.needsNextBowler]);

  if (!match) {
    return (
      <div className="card">
        <p className="muted" style={{ margin: 0 }}>
          Select a match from Schedule &amp; Teams first.
        </p>
      </div>
    );
  }

  if (!creatorToken && !isAdminLoggedIn()) {
    return (
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Scorer Console Locked</h3>
        <p className="muted">
          Only the creator of <strong>{match.title}</strong> or the site owner can score or terminate
          this match.
        </p>
        <button type="button" className="primary" onClick={() => onOpenViewer(match.id)}>
          Watch Live Score (Read-Only)
        </button>
      </div>
    );
  }

  const battingPlayers = currentInnings
    ? (players || []).filter((p) => Number(p.team_id) === Number(currentInnings.batting_team_id))
    : [];
  const bowlingPlayers = currentInnings
    ? (players || []).filter((p) => Number(p.team_id) === Number(currentInnings.bowling_team_id))
    : [];

  const availableBatters = battingPlayers.filter(
    (p) => !dismissedIds.has(Number(p.id)) && Number(p.id) !== Number(nonStrikerId)
  );

  const availableBowlers = bowlingPlayers.filter((p) => {
    const id = Number(p.id);
    const balls = Number(bowlerBalls[id] || 0);
    if (maxBowlerBalls > 0 && balls >= maxBowlerBalls) return false;
    if (lastOverBowlerId && id === lastOverBowlerId) return false;
    return true;
  });

  async function handleStartInnings(battingTeamId, bowlingTeamId) {
    setError('');
    setBusy(true);
    try {
      await apiRequest(`/api/matches/${match.id}/innings`, {
        method: 'POST',
        creatorToken,
        body: JSON.stringify({ battingTeamId, bowlingTeamId })
      });
      const updated = await apiRequest(`/api/matches/${match.id}`);
      onStateUpdate(updated);
      setStrikerId('');
      setNonStrikerId('');
      setBowlerId('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleBall({ runsOffBat = 0, isWicket = false }) {
    if (!currentInnings || !strikerId || !nonStrikerId || !bowlerId) {
      setError('Please select Striker, Non-Striker, and Bowler.');
      return;
    }
    if (Number(strikerId) === Number(nonStrikerId)) {
      setError('Striker and Non-Striker must be different players.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const updated = await apiRequest(`/api/innings/${currentInnings.id}/balls`, {
        method: 'POST',
        creatorToken,
        body: JSON.stringify({
          strikerId: Number(strikerId),
          nonStrikerId: Number(nonStrikerId),
          bowlerId: Number(bowlerId),
          runsOffBat,
          extraType,
          extraRuns: extraType === 'NONE' ? 0 : Math.max(1, Number(extraRuns) || 1),
          isWicket,
          wicketType: isWicket ? wicketType : null,
          dismissedPlayerId: isWicket ? Number(strikerId) : null
        })
      });
      onStateUpdate(updated);
      setExtraType('NONE');
      setExtraRuns(0);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleUndo() {
    if (!currentInnings) return;
    setError('');
    setBusy(true);
    try {
      const updated = await apiRequest(`/api/innings/${currentInnings.id}/undo`, {
        method: 'POST',
        creatorToken
      });
      onStateUpdate(updated);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTerminate() {
    const ok = window.confirm(`Terminate "${match.title}" permanently?`);
    if (!ok) return;
    setError('');
    setBusy(true);
    try {
      await apiRequest(`/api/matches/${match.id}`, {
        method: 'DELETE',
        creatorToken
      });
      removeCreatorToken(match.id);
      onMatchTerminated(match.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const nextBattingTeamId =
    currentInnings && Number(currentInnings.batting_team_id) === Number(match.team_a_id)
      ? match.team_b_id
      : match.team_a_id;
  const nextBowlingTeamId =
    currentInnings && Number(currentInnings.batting_team_id) === Number(match.team_a_id)
      ? match.team_a_id
      : match.team_b_id;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <h3 style={{ margin: 0 }}>{match.title}</h3>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>
              {match.overs_limit} overs • Max{' '}
              {meta.maxOversPerBowler || Math.max(1, Math.ceil(match.overs_limit / 5))} over(s) per
              bowler
            </p>
          </div>
          <button type="button" className="danger" onClick={handleTerminate} disabled={busy}>
            Terminate Match
          </button>
        </div>
      </div>

      {!currentInnings ? (
        <div className="card">
          <h3>Start 1st Innings</h3>
          <p className="muted">Choose which team bats first:</p>
          <div className="row" style={{ gap: 10 }}>
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => handleStartInnings(match.team_a_id, match.team_b_id)}
            >
              {match.team_a_name} Bats First
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => handleStartInnings(match.team_b_id, match.team_a_id)}
            >
              {match.team_b_name} Bats First
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="card">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <div className="row" style={{ gap: 10 }}>
                  <h2 style={{ margin: 0 }}>
                    {currentInnings.batting_short}: {currentInnings.total_runs}/
                    {currentInnings.wickets} ({currentInnings.overs} / {match.overs_limit} ov)
                  </h2>
                  {isFreeHit && <span className="free-hit-badge">FREE HIT</span>}
                </div>
                {currentInnings.target_runs && (
                  <div className="muted" style={{ fontSize: 13 }}>
                    Target: {currentInnings.target_runs}
                  </div>
                )}
              </div>
              <button type="button" onClick={handleUndo} disabled={busy}>
                Undo Last Ball
              </button>
            </div>
            {isFreeHit && (
              <div className="free-hit-banner">
                FREE HIT — Next legal delivery! Batter can only be out Run Out, Obstructing the
                Field, or Hit the Ball Twice.
              </div>
            )}
          </div>

          {meta.isCompleted && (
            <div className="card" style={{ border: '1px solid var(--primary)' }}>
              <strong style={{ color: 'var(--primary)' }}>Innings Complete!</strong>{' '}
              {currentInnings.wickets >= meta.maxWickets
                ? 'All out.'
                : currentInnings.target_runs &&
                  currentInnings.total_runs >= currentInnings.target_runs
                ? 'Target chased!'
                : 'Overs completed.'}
              {currentInnings.innings_number === 1 && (
                <div style={{ marginTop: 10 }}>
                  <button
                    type="button"
                    className="primary"
                    disabled={busy}
                    onClick={() => handleStartInnings(nextBattingTeamId, nextBowlingTeamId)}
                  >
                    Start 2nd Innings
                  </button>
                </div>
              )}
            </div>
          )}

          {!meta.isCompleted && (
            <div className="card" style={{ display: 'grid', gap: 12 }}>
              <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                <label>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Striker
                  </div>
                  <select value={strikerId} onChange={(e) => setStrikerId(e.target.value)}>
                    <option value="">Select Striker</option>
                    {battingPlayers.map((p) => {
                      const out = dismissedIds.has(Number(p.id));
                      return (
                        <option key={p.id} value={p.id} disabled={out}>
                          {p.full_name} {out ? '(OUT)' : ''}
                        </option>
                      );
                    })}
                  </select>
                </label>

                <label>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Non-Striker
                  </div>
                  <select value={nonStrikerId} onChange={(e) => setNonStrikerId(e.target.value)}>
                    <option value="">Select Non-Striker</option>
                    {battingPlayers.map((p) => {
                      const out = dismissedIds.has(Number(p.id));
                      return (
                        <option key={p.id} value={p.id} disabled={out}>
                          {p.full_name} {out ? '(OUT)' : ''}
                        </option>
                      );
                    })}
                  </select>
                </label>

                <label>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Bowler
                  </div>
                  <select value={bowlerId} onChange={(e) => setBowlerId(e.target.value)}>
                    <option value="">Select Bowler</option>
                    {bowlingPlayers.map((p) => {
                      const id = Number(p.id);
                      const balls = Number(bowlerBalls[id] || 0);
                      const ovText = `${Math.floor(balls / 6)}.${balls % 6}`;
                      const maxed = maxBowlerBalls > 0 && balls >= maxBowlerBalls;
                      const prevOver = lastOverBowlerId && id === lastOverBowlerId;
                      return (
                        <option key={p.id} value={p.id} disabled={maxed || prevOver}>
                          {p.full_name} ({ovText}/{meta.maxOversPerBowler})
                          {maxed ? ' [MAX]' : prevOver ? ' [LAST OV]' : ''}
                        </option>
                      );
                    })}
                  </select>
                </label>
              </div>

              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                {[0, 1, 2, 3, 4, 6].map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={r === 4 || r === 6 ? 'primary' : ''}
                    disabled={busy}
                    onClick={() => handleBall({ runsOffBat: r })}
                  >
                    {r === 0 ? 'Dot (0)' : `${r} Run${r > 1 ? 's' : ''}`}
                  </button>
                ))}
              </div>

              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <select value={extraType} onChange={(e) => setExtraType(e.target.value)}>
                  <option value="NONE">No Extra</option>
                  <option value="WIDE">Wide</option>
                  <option value="NO_BALL">No Ball</option>
                  <option value="BYE">Bye</option>
                  <option value="LEG_BYE">Leg Bye</option>
                </select>
                {extraType !== 'NONE' && (
                  <input
                    type="number"
                    min={1}
                    max={7}
                    value={extraRuns || 1}
                    onChange={(e) => setExtrasRunsSafe(e.target.value)}
                    style={{ width: 70 }}
                  />
                )}
                <select value={wicketType} onChange={(e) => setWicketType(e.target.value)}>
                  <option value="Caught" disabled={isFreeHit}>Caught</option>
                  <option value="Bowled" disabled={isFreeHit}>Bowled</option>
                  <option value="LBW" disabled={isFreeHit}>LBW</option>
                  <option value="Run Out">Run Out</option>
                  <option value="Stumped" disabled={isFreeHit}>Stumped</option>
                  <option value="Obstructing the Field">Obstructing the Field</option>
                  <option value="Hit the Ball Twice">Hit the Ball Twice</option>
                </select>
                <button
                  type="button"
                  className="danger"
                  disabled={busy}
                  onClick={() => handleBall({ runsOffBat: 0, isWicket: true })}
                >
                  WICKET
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {error && <p style={{ color: 'var(--danger)', margin: 0 }}>{error}</p>}

      {showBatterModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(32, 41, 35, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 50
          }}
        >
          <div className="card" style={{ width: '90%', maxWidth: 420 }}>
            <h3 style={{ marginTop: 0 }}>Select Next Batter</h3>
            <p className="muted" style={{ fontSize: 13 }}>
              Dismissed batters cannot bat again in this innings.
            </p>
            <div style={{ display: 'grid', gap: 8 }}>
              {availableBatters.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="primary"
                  onClick={() => {
                    setStrikerId(String(p.id));
                    setShowBatterModal(false);
                  }}
                >
                  {p.full_name}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {showBowlerModal && !showBatterModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(32, 41, 35, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 50
          }}
        >
          <div className="card" style={{ width: '90%', maxWidth: 420 }}>
            <h3 style={{ marginTop: 0 }}>Over Complete — Select Next Bowler</h3>
            <p className="muted" style={{ fontSize: 13 }}>
              Max {meta.maxOversPerBowler} over(s) per bowler. Same bowler cannot bowl consecutive
              overs.
            </p>
            <div style={{ display: 'grid', gap: 8 }}>
              {availableBowlers.map((p) => {
                const balls = Number(bowlerBalls[Number(p.id)] || 0);
                const ovText = `${Math.floor(balls / 6)}.${balls % 6}`;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className="primary"
                    onClick={() => {
                      setBowlerId(String(p.id));
                      setShowBowlerModal(false);
                    }}
                  >
                    {p.full_name} ({ovText}/{meta.maxOversPerBowler} ov)
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  function setExtrasRunsSafe(val) {
    setExtraRuns(Number(val));
  }
}