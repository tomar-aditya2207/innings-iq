import { useEffect, useState } from 'react';
import { apiRequest, getCreatorToken, removeCreatorToken } from '../api.js';

export default function ScorerConsole({
  matchState,
  players,
  onStateUpdate,
  onMatchTerminated,
  onOpenViewer
}) {
  const match = matchState?.match;
  const currentInnings = matchState?.currentInnings;
  const activeCrease = matchState?.activeCrease;
  const creatorToken = getCreatorToken(match?.id);

  const [battingTeamId, setBattingTeamId] = useState(match?.team_a_id || '');
  const [strikerId, setStrikerId] = useState('');
  const [nonStrikerId, setNonStrikerId] = useState('');
  const [bowlerId, setBowlerId] = useState('');
  const [isWicket, setIsWicket] = useState(false);
  const [wicketType, setWicketType] = useState('Caught');
  const [dismissedWho, setDismissedWho] = useState('STRIKER');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (match) setBattingTeamId(match.team_a_id);
  }, [match?.id]);

  const activeBatTeam = currentInnings?.batting_team_id || Number(battingTeamId);
  const activeBowlTeam =
    currentInnings?.bowling_team_id ||
    (match ? (Number(battingTeamId) === match.team_a_id ? match.team_b_id : match.team_a_id) : null);

  const batters = players.filter((p) => p.team_id === activeBatTeam);
  const bowlers = players.filter((p) => p.team_id === activeBowlTeam);

  useEffect(() => {
    if (batters.length >= 2) {
      setStrikerId((prev) =>
        batters.some((b) => String(b.id) === String(prev)) ? prev : batters[0].id
      );
      setNonStrikerId((prev) =>
        batters.some((b) => String(b.id) === String(prev))
          ? prev
          : batters[1].id
      );
    }
    if (bowlers.length >= 1) {
      setBowlerId((prev) =>
        bowlers.some((b) => String(b.id) === String(prev)) ? prev : bowlers[0].id
      );
    }
  }, [activeBatTeam, activeBowlTeam, players.length]);

  // Only sync crease from backend when a delivery is recorded or undone,
  // so the 2-second HTTP polling loop never overwrites a manual Swap Strike click.
  useEffect(() => {
    if (!activeCrease) return;

    const pickNextAvailable = (occupiedId) =>
      batters.find((b) => String(b.id) !== String(occupiedId))?.id || '';

    if (activeCrease.strikerId && activeCrease.nonStrikerId) {
      setStrikerId(activeCrease.strikerId);
      setNonStrikerId(activeCrease.nonStrikerId);
    } else if (!activeCrease.strikerId && activeCrease.nonStrikerId) {
      setNonStrikerId(activeCrease.nonStrikerId);
      setStrikerId(pickNextAvailable(activeCrease.nonStrikerId));
    } else if (activeCrease.strikerId && !activeCrease.nonStrikerId) {
      setStrikerId(activeCrease.strikerId);
      setNonStrikerId(pickNextAvailable(activeCrease.strikerId));
    }

    if (activeCrease.bowlerId) {
      setBowlerId(activeCrease.bowlerId);
    }
  }, [
    currentInnings?.id,
    currentInnings?.legal_balls,
    currentInnings?.total_runs,
    currentInnings?.wickets
  ]);

  if (!match) {
    return <div className="card">Select or create a match from Schedule &amp; Teams to start scoring.</div>;
  }

  if (!creatorToken) {
    return (
      <div className="card">
        <h3>Scorer Console Locked — {match.title}</h3>
        <p className="muted">
          Only the user who created this match can score, undo deliveries, start innings, or terminate it.
          You can still watch the live score in read-only mode.
        </p>
        <button className="primary" onClick={() => onOpenViewer?.(match.id)}>
          Open Live Scoreboard
        </button>
      </div>
    );
  }

  function handleSwapEnds() {
    setStrikerId(nonStrikerId);
    setNonStrikerId(strikerId);
  }

  async function handleCopyScorerLink() {
    const url = `${window.location.origin}/?match=${match.id}&scorer=${creatorToken}`;
    await navigator.clipboard.writeText(url);
    setNotice('Private scorer link copied.');
  }

  async function handleStartInnings(inningsNum) {
    setError('');
    setNotice('');
    try {
      const batId = Number(battingTeamId);
      const bowlId = batId === match.team_a_id ? match.team_b_id : match.team_a_id;
      await apiRequest(`/api/matches/${match.id}/innings`, {
        method: 'POST',
        creatorToken,
        body: JSON.stringify({ battingTeamId: batId, bowlingTeamId: bowlId })
      });
      const updated = await apiRequest(`/api/matches/${match.id}`);
      onStateUpdate(updated);
    } catch (err) {
      setError(err.message || `Could not start Innings ${inningsNum}`);
    }
  }

  async function sendBall({ runsOffBat = 0, extraType = 'NONE', extraRuns = 0 }) {
    setError('');
    setNotice('');
    if (String(strikerId) === String(nonStrikerId)) {
      setError('Striker and Non-striker must be different batters.');
      return;
    }
    try {
      const outId = dismissedWho === 'NON_STRIKER' ? Number(nonStrikerId) : Number(strikerId);
      const updated = await apiRequest(`/api/innings/${currentInnings.id}/balls`, {
        method: 'POST',
        creatorToken,
        body: JSON.stringify({
          strikerId: Number(strikerId),
          nonStrikerId: Number(nonStrikerId),
          bowlerId: Number(bowlerId),
          runsOffBat,
          extraType,
          extraRuns,
          isWicket,
          wicketType: isWicket ? wicketType : null,
          dismissedPlayerId: isWicket ? outId : null
        })
      });
      setIsWicket(false);
      setDismissedWho('STRIKER');
      onStateUpdate(updated);
      if (updated?.activeCrease?.overCompleted) {
        setNotice('Over completed — strike switched automatically. Select next bowler if needed.');
      }
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleUndo() {
    if (!currentInnings) return;
    setError('');
    setNotice('');
    try {
      const updated = await apiRequest(`/api/innings/${currentInnings.id}/undo`, {
        method: 'POST',
        creatorToken
      });
      onStateUpdate(updated);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleTerminateMatch() {
    const confirmed = window.confirm(
      `Terminate "${match.title}" and permanently delete all its innings and ball history?`
    );
    if (!confirmed) return;

    setError('');
    try {
      await apiRequest(`/api/matches/${match.id}`, {
        method: 'DELETE',
        creatorToken
      });
      removeCreatorToken(match.id);
      onMatchTerminated?.(match.id);
    } catch (err) {
      setError(err.message || 'Could not terminate match');
    }
  }

  return (
    <div className="card">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
        <div>
          <h3 style={{ margin: 0 }}>Scorer Console — {match.title}</h3>
          <div className="muted" style={{ fontSize: 12 }}>
            {match.overs_limit} overs limit • Auto strike switch on 1, 3, and end of over
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" onClick={handleCopyScorerLink}>
            Copy Scorer Link
          </button>
          <button type="button" className="danger" onClick={handleTerminateMatch}>
            Terminate Match
          </button>
        </div>
      </div>

      <div className="row" style={{ marginBottom: 12 }}>
        <label className="muted">Batting team:</label>
        <select value={battingTeamId} onChange={(e) => setBattingTeamId(e.target.value)}>
          <option value={match.team_a_id}>{match.team_a_name}</option>
          <option value={match.team_b_id}>{match.team_b_name}</option>
        </select>
        <button type="button" className="primary" onClick={() => handleStartInnings(currentInnings ? 2 : 1)}>
          {currentInnings ? 'Start Innings 2' : 'Start Innings 1'}
        </button>
      </div>

      {currentInnings && (
        <>
          <div className="score-big">
            {currentInnings.batting_short} {currentInnings.total_runs}/{currentInnings.wickets} (
            {currentInnings.overs} / {match.overs_limit})
          </div>

          <div className="row" style={{ marginBottom: 12 }}>
            <select value={strikerId} onChange={(e) => setStrikerId(e.target.value)}>
              {batters.map((p) => (
                <option key={p.id} value={p.id}>
                  Striker *: {p.full_name}
                </option>
              ))}
            </select>
            <button type="button" onClick={handleSwapEnds}>
              ⇄ Swap Strike
            </button>
            <select value={nonStrikerId} onChange={(e) => setNonStrikerId(e.target.value)}>
              {batters.map((p) => (
                <option key={p.id} value={p.id}>
                  Non-striker: {p.full_name}
                </option>
              ))}
            </select>
            <select value={bowlerId} onChange={(e) => setBowlerId(e.target.value)}>
              {bowlers.map((p) => (
                <option key={p.id} value={p.id}>
                  Bowler: {p.full_name}
                </option>
              ))}
            </select>
          </div>

          <div className="row" style={{ marginBottom: 10 }}>
            {[0, 1, 2, 3, 4, 6].map((r) => (
              <button key={r} type="button" className="primary" onClick={() => sendBall({ runsOffBat: r })}>
                {r}
              </button>
            ))}
            <button type="button" onClick={() => sendBall({ extraType: 'WIDE', extraRuns: 1 })}>WIDE</button>
            <button type="button" onClick={() => sendBall({ extraType: 'NO_BALL', extraRuns: 1 })}>NO BALL</button>
            <button type="button" onClick={() => sendBall({ extraType: 'BYE', extraRuns: 1 })}>BYE 1</button>
            <button type="button" onClick={() => sendBall({ extraType: 'LEG_BYE', extraRuns: 1 })}>LEG BYE 1</button>
          </div>

          <div className="row">
            <button type="button" className={isWicket ? 'danger' : ''} onClick={() => setIsWicket((v) => !v)}>
              {isWicket ? 'WICKET: ON' : 'WICKET?'}
            </button>
            {isWicket && (
              <>
                <select value={wicketType} onChange={(e) => setWicketType(e.target.value)}>
                  <option>Caught</option>
                  <option>Bowled</option>
                  <option>LBW</option>
                  <option>Run Out</option>
                  <option>Stumped</option>
                </select>
                {wicketType === 'Run Out' && (
                  <select value={dismissedWho} onChange={(e) => setDismissedWho(e.target.value)}>
                    <option value="STRIKER">Out: Striker</option>
                    <option value="NON_STRIKER">Out: Non-striker</option>
                  </select>
                )}
              </>
            )}
            <button type="button" onClick={handleUndo}>Undo Last Ball</button>
          </div>
        </>
      )}
      {notice && <p style={{ color: '#4ade80' }}>{notice}</p>}
      {error && <p style={{ color: '#f87171' }}>{error}</p>}
    </div>
  );
}