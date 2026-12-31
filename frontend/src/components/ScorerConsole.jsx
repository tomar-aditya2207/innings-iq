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
  const [penaltySide, setPenaltySide] = useState('BATTING');
  const [wicketType, setWicketType] = useState('Caught');
  const [fielderId, setFielderId] = useState('');
  const [secondaryFielderId, setSecondaryFielderId] = useState('');
  const [isKeeperDismissal, setIsKeeperDismissal] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [showBatterModal, setShowBatterModal] = useState(false);
  const [showBowlerModal, setShowBowlerModal] = useState(false);
  const [undoPreview, setUndoPreview] = useState(null);
  const [showUndoModal, setShowUndoModal] = useState(false);
  const [showRetireModal, setShowRetireModal] = useState(false);
  const [retireBatterId, setRetireBatterId] = useState('');
  const [retireType, setRetireType] = useState('RETIRED_HURT');

  const match = matchState?.match;
  const currentInnings = matchState?.currentInnings;
  const activeCrease = matchState?.activeCrease;
  const meta = matchState?.inningsMeta || {};
  const isFreeHit = Boolean(meta.isFreeHit);
  const creatorToken = match ? getCreatorToken(match.id) : null;

  const dismissedIds = new Set((meta.dismissedPlayerIds || []).map(Number));
  const retiredHurtIds = new Set((meta.retiredHurtPlayerIds || []).map(Number));
  const bowlerBalls = meta.bowlerLegalBalls || {};
  const maxBowlerBalls = (meta.maxOversPerBowler || 0) * 6;
  const lastOverBowlerId = meta.lastOverBowlerId ? Number(meta.lastOverBowlerId) : null;

  useEffect(() => {
    if (isFreeHit) setWicketType('Run Out');
  }, [isFreeHit]);

  useEffect(() => {
    if (wicketType === 'Stumped') setIsKeeperDismissal(true);
    else if (wicketType !== 'Caught') setIsKeeperDismissal(false);
  }, [wicketType]);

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

  const activePairIds = new Set([Number(strikerId || 0), Number(nonStrikerId || 0)]);

  const availableBatters = battingPlayers.filter(
    (p) =>
      !dismissedIds.has(Number(p.id)) &&
      !retiredHurtIds.has(Number(p.id)) &&
      !activePairIds.has(Number(p.id))
  );

  const returningBatters = battingPlayers.filter(
    (p) => retiredHurtIds.has(Number(p.id)) && !activePairIds.has(Number(p.id))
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
          dismissedPlayerId: isWicket ? Number(strikerId) : null,
          fielderId: isWicket && fielderId ? Number(fielderId) : null,
          secondaryFielderId:
            isWicket && wicketType === 'Run Out' && secondaryFielderId
              ? Number(secondaryFielderId)
              : null,
          isKeeperDismissal: isWicket && isKeeperDismissal
        })
      });
      onStateUpdate(updated);
      setExtraType('NONE');
      setExtraRuns(0);
      setFielderId('');
      setSecondaryFielderId('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handlePenalty() {
    if (!currentInnings || !strikerId || !nonStrikerId || !bowlerId) {
      setError('Select Striker, Non-Striker, and Bowler before awarding penalty runs.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const updated = await apiRequest(`/api/innings/${currentInnings.id}/penalty`, {
        method: 'POST',
        creatorToken,
        body: JSON.stringify({
          strikerId: Number(strikerId),
          nonStrikerId: Number(nonStrikerId),
          bowlerId: Number(bowlerId),
          runs: 5,
          awardedTo: penaltySide
        })
      });
      onStateUpdate(updated);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function openUndoModal() {
    if (!currentInnings) return;
    setError('');
    setBusy(true);
    try {
      const preview = await apiRequest(`/api/innings/${currentInnings.id}/undo-preview`, {
        creatorToken
      });
      setUndoPreview(preview);
      setShowUndoModal(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmUndo() {
    if (!currentInnings) return;
    setShowUndoModal(false);
    setBusy(true);
    setError('');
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
      setUndoPreview(null);
    }
  }

  async function handleRetireSubmit() {
    if (!currentInnings || !retireBatterId || !strikerId || !nonStrikerId || !bowlerId) {
      setError('Please select the active batters, bowler, and batter to retire.');
      return;
    }
    setShowRetireModal(false);
    setBusy(true);
    setError('');
    try {
      const updated = await apiRequest(`/api/innings/${currentInnings.id}/retire`, {
        method: 'POST',
        creatorToken,
        body: JSON.stringify({
          strikerId: Number(strikerId),
          nonStrikerId: Number(nonStrikerId),
          bowlerId: Number(bowlerId),
          batterId: Number(retireBatterId),
          type: retireType
        })
      });
      onStateUpdate(updated);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSelectNextBatter(player) {
    const isReturning = retiredHurtIds.has(Number(player.id));
    const fillNonStriker =
      activeCrease?.retiredSlot === 'nonStriker' || (!strikerId && nonStrikerId);
    if (fillNonStriker) setNonStrikerId(String(player.id));
    else setStrikerId(String(player.id));

    setShowBatterModal(false);
    if (isReturning && currentInnings && bowlerId) {
      const nextStriker = fillNonStriker ? strikerId : String(player.id);
      const nextNonStriker = fillNonStriker ? String(player.id) : nonStrikerId;
      if (!nextStriker || !nextNonStriker) return;

      setBusy(true);
      try {
        const updated = await apiRequest(`/api/innings/${currentInnings.id}/return-batter`, {
          method: 'POST',
          creatorToken,
          body: JSON.stringify({
            strikerId: Number(nextStriker),
            nonStrikerId: Number(nextNonStriker),
            bowlerId: Number(bowlerId),
            batterId: Number(player.id)
          })
        });
        onStateUpdate(updated);
      } catch (err) {
        setError(err.message);
      } finally {
        setBusy(false);
      }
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

  const needsFielder = ['Caught', 'Stumped', 'Run Out'].includes(wicketType);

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
              <button type="button" onClick={openUndoModal} disabled={busy}>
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
              {match.result_text && (
                <div style={{ marginTop: 6, fontWeight: 700 }}>{match.result_text}</div>
              )}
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
            <>
              <div className="card" style={{ display: 'grid', gap: 12 }}>
                <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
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

                  <button
                    type="button"
                    disabled={busy || (!strikerId && !nonStrikerId)}
                    onClick={() => {
                      setRetireBatterId(strikerId || nonStrikerId);
                      setShowRetireModal(true);
                    }}
                  >
                    Retire Batter
                  </button>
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
                      onChange={(e) => setExtraRuns(Number(e.target.value))}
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
                  {needsFielder && (
                    <select value={fielderId} onChange={(e) => setFielderId(e.target.value)}>
                      <option value="">Fielder / Keeper (opt)</option>
                      {bowlingPlayers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.full_name}
                        </option>
                      ))}
                    </select>
                  )}
                  {wicketType === 'Caught' && (
                    <label className="row" style={{ gap: 4, fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={isKeeperDismissal}
                        onChange={(e) => setIsKeeperDismissal(e.target.checked)}
                      />
                      Keeper (†)
                    </label>
                  )}
                  {wicketType === 'Run Out' && (
                    <select
                      value={secondaryFielderId}
                      onChange={(e) => setSecondaryFielderId(e.target.value)}
                    >
                      <option value="">2nd Fielder (opt)</option>
                      {bowlingPlayers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.full_name}
                        </option>
                      ))}
                    </select>
                  )}
                  <select value={penaltySide} onChange={(e) => setPenaltySide(e.target.value)}>
                    <option value="BATTING">Penalty → Batting</option>
                    <option value="FIELDING">Penalty → Fielding</option>
                  </select>
                  <button type="button" onClick={handlePenalty} disabled={busy}>
                    +5 Penalty
                  </button>
                </div>
              </div>

              <div className="scorer-keypad-dock">
                <div className="scorer-keypad">
                  {[0, 1, 2, 3, 4, 6].map((r) => (
                    <button
                      key={r}
                      type="button"
                      className={r === 4 || r === 6 ? 'primary' : ''}
                      disabled={busy}
                      onClick={() => handleBall({ runsOffBat: r })}
                    >
                      {r === 0 ? '0' : r}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="danger"
                    disabled={busy}
                    onClick={() => handleBall({ runsOffBat: 0, isWicket: true })}
                    style={{ gridColumn: 'span 6' }}
                  >
                    WICKET ({wicketType})
                  </button>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {error && <p style={{ color: 'var(--danger)', margin: 0 }}>{error}</p>}

      {showUndoModal && undoPreview && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(32, 41, 35, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 60
          }}
        >
          <div className="card" style={{ width: '90%', maxWidth: 420 }}>
            <h3 style={{ marginTop: 0 }}>Confirm Undo</h3>
            <p style={{ margin: '0 0 8px' }}>
              <strong>Over {undoPreview.overLabel}:</strong> {undoPreview.summary}
            </p>
            {undoPreview.reopensInnings && (
              <p style={{ color: 'var(--amber)', fontSize: 13, margin: '0 0 8px' }}>
                This will reopen the completed innings/match.
              </p>
            )}
            {undoPreview.restoresFreeHit && (
              <p style={{ color: 'var(--amber)', fontSize: 13, margin: '0 0 8px' }}>
                Undoing this delivery restores a pending Free Hit.
              </p>
            )}
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
              <button type="button" onClick={() => setShowUndoModal(false)}>
                Cancel
              </button>
              <button type="button" className="danger" onClick={confirmUndo} disabled={busy}>
                Yes, Undo Event
              </button>
            </div>
          </div>
        </div>
      )}

      {showRetireModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(32, 41, 35, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 60
          }}
        >
          <div className="card" style={{ width: '90%', maxWidth: 420, display: 'grid', gap: 12 }}>
            <h3 style={{ margin: 0 }}>Retire Batter</h3>
            <label>
              Batter
              <select value={retireBatterId} onChange={(e) => setRetireBatterId(e.target.value)}>
                {strikerId && (
                  <option value={strikerId}>
                    {battingPlayers.find((p) => String(p.id) === String(strikerId))?.full_name ||
                      'Striker'}{' '}
                    (Striker)
                  </option>
                )}
                {nonStrikerId && (
                  <option value={nonStrikerId}>
                    {battingPlayers.find((p) => String(p.id) === String(nonStrikerId))
                      ?.full_name || 'Non-Striker'}{' '}
                    (Non-Striker)
                  </option>
                )}
              </select>
            </label>
            <label>
              Reason
              <select value={retireType} onChange={(e) => setRetireType(e.target.value)}>
                <option value="RETIRED_HURT">Retired Hurt (can return later)</option>
                <option value="RETIRED_OUT">Retired Out (counts as wicket)</option>
              </select>
            </label>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setShowRetireModal(false)}>
                Cancel
              </button>
              <button type="button" className="primary" onClick={handleRetireSubmit} disabled={busy}>
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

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
              Dismissed batters cannot bat again. Retired-hurt batters may return here.
            </p>
            <div style={{ display: 'grid', gap: 8 }}>
              {availableBatters.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="primary"
                  onClick={() => handleSelectNextBatter(p)}
                >
                  {p.full_name}
                </button>
              ))}
              {returningBatters.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectNextBatter(p)}
                >
                  {p.full_name} (Return from Injury)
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
}