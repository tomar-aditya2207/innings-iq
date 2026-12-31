import { useEffect, useState } from 'react';

export default function ViewerBoard({ matchState, players = [], initialView = 'live' }) {
  const [viewMode, setViewMode] = useState(initialView); // 'live' | 'scorecard'
  const [selectedInningsId, setSelectedInningsId] = useState(null);
  const [shareToast, setShareToast] = useState('');

  useEffect(() => {
    setViewMode(initialView);
  }, [initialView]);

  const match = matchState?.match;
  const innings = matchState?.innings || [];
  const currentInnings = matchState?.currentInnings;
  const recentDeliveries = matchState?.recentDeliveries || [];
  const activeCrease = matchState?.activeCrease;
  const meta = matchState?.inningsMeta;
  const scorecards = matchState?.scorecards || [];
  const pom = matchState?.playerOfTheMatch;

  useEffect(() => {
    if (scorecards.length === 0) {
      setSelectedInningsId(null);
      return;
    }
    if (!scorecards.some((s) => s.inningsId === selectedInningsId)) {
      setSelectedInningsId(scorecards[scorecards.length - 1].inningsId);
    }
  }, [scorecards, selectedInningsId]);

  if (!match) {
    return (
      <div className="card">
        <p className="muted" style={{ margin: 0 }}>
          Select a match from Schedule &amp; Teams to view the live scoreboard.
        </p>
      </div>
    );
  }

  if (!currentInnings) {
    return (
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
          <h3 style={{ margin: 0 }}>{match.title}</h3>
          <span className="status-chip upcoming">Upcoming</span>
        </div>
        <p className="muted" style={{ margin: 0 }}>
          {match.overs_limit} overs • Waiting for the scorer to start the 1st innings.
        </p>
      </div>
    );
  }

  const legalBalls = Number(currentInnings.legal_balls || 0);
  const totalRuns = Number(currentInnings.total_runs || 0);
  const maxBalls = Number(match.overs_limit || 0) * 6;
  const remainingBalls = Math.max(0, maxBalls - legalBalls);

  const crr = legalBalls > 0 ? ((totalRuns * 6) / legalBalls).toFixed(2) : '0.00';
  const target = currentInnings.target_runs ? Number(currentInnings.target_runs) : null;
  const runsNeeded = target != null ? Math.max(0, target - totalRuns) : null;
  const rrr =
    target != null && remainingBalls > 0 ? ((runsNeeded * 6) / remainingBalls).toFixed(2) : null;

  const findName = (id) => {
    if (!id) return '—';
    const p = players.find((x) => Number(x.id) === Number(id));
    if (p) return p.full_name;
    for (const d of recentDeliveries) {
      if (Number(d.striker_id) === Number(id) && d.striker_name) return d.striker_name;
      if (Number(d.non_striker_id) === Number(id) && d.non_striker_name) return d.non_striker_name;
      if (Number(d.bowler_id) === Number(id) && d.bowler_name) return d.bowler_name;
    }
    return '—';
  };

  const currentScorecard = scorecards[scorecards.length - 1];
  const partnershipRuns = Number(currentScorecard?.currentPartnership?.runs || 0);
  const partnershipBalls = Number(currentScorecard?.currentPartnership?.balls || 0);

  const bowlerId = activeCrease?.bowlerId;
  const bowlerBalls = bowlerId ? Number(meta?.bowlerLegalBalls?.[Number(bowlerId)] || 0) : 0;
  const bowlerOvers = `${Math.floor(bowlerBalls / 6)}.${bowlerBalls % 6}`;

  const lastSix = [...recentDeliveries]
    .filter((d) => !d.event_type || d.event_type === 'DELIVERY')
    .slice(0, 6)
    .reverse();

  const formatBall = (d) => {
    if (d.is_wicket) return 'W';
    if (d.extra_type === 'WIDE') return `${Number(d.extra_runs || 1)}wd`;
    if (d.extra_type === 'NO_BALL') {
      return `${Number(d.runs_off_bat || 0) + Number(d.extra_runs || 1)}nb`;
    }
    if (d.extra_type === 'BYE') return `${Number(d.extra_runs || 1)}b`;
    if (d.extra_type === 'LEG_BYE') return `${Number(d.extra_runs || 1)}lb`;
    return String(d.runs_off_bat ?? 0);
  };

  const getBallClass = (d) => {
    if (d.is_wicket) return 'pill wicket';
    if (d.extra_type && d.extra_type !== 'NONE') return 'pill extra';
    if (Number(d.runs_off_bat) === 6) return 'pill six';
    if (Number(d.runs_off_bat) === 4) return 'pill four';
    return 'pill';
  };

  async function handleShare() {
    const scoreLines = innings
      .map(
        (i) =>
          `${i.batting_team_name || i.batting_short}: ${i.total_runs}/${i.wickets} (${i.overs} ov)`
      )
      .join('\n');

    let topBatter = null;
    let bestBowler = null;
    for (const sc of scorecards) {
      for (const b of sc.batting) {
        if (!topBatter || b.runs > topBatter.runs) topBatter = b;
      }
      for (const bw of sc.bowling) {
        if (
          !bestBowler ||
          bw.wickets > bestBowler.wickets ||
          (bw.wickets === bestBowler.wickets && bw.runs < bestBowler.runs)
        ) {
          bestBowler = bw;
        }
      }
    }

    const shareUrl = `${window.location.origin}/api/share/${match.id}`;
    const lines = [
      `*Innings IQ — Match Summary*`,
      `${match.team_a_name} vs ${match.team_b_name} (${match.overs_limit} ov)`,
      '',
      scoreLines
    ];

    if (match.result_text) {
      lines.push(`Result: ${match.result_text}`);
    } else if (match.status === 'LIVE') {
      lines.push(`Status: LIVE`);
    }

    if (topBatter && topBatter.runs > 0) {
      lines.push('', `Top Batter: ${topBatter.name} - ${topBatter.runs} (${topBatter.balls})`);
    }
    if (bestBowler && bestBowler.wickets > 0) {
      lines.push(
        `Best Bowler: ${bestBowler.name} - ${bestBowler.wickets}/${bestBowler.runs} (${bestBowler.overs} ov)`
      );
    }
    if (pom?.name) {
      lines.push(`Player of the Match: ${pom.name}`);
    }
    lines.push('', `Live Scorecard: ${shareUrl}`);

    const text = lines.join('\n');
    try {
      if (navigator.share) {
        await navigator.share({ title: match.title, text });
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setShareToast('Summary copied!');
        setTimeout(() => setShareToast(''), 2500);
        return;
      }
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    } catch {
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    }
  }

  const activeScorecard =
    scorecards.find((s) => s.inningsId === selectedInningsId) || scorecards[scorecards.length - 1];

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <div className="subtabs" style={{ flex: 1 }}>
          <button
            type="button"
            className={viewMode === 'live' ? 'active' : ''}
            onClick={() => setViewMode('live')}
          >
            Live
          </button>
          <button
            type="button"
            className={viewMode === 'scorecard' ? 'active' : ''}
            onClick={() => setViewMode('scorecard')}
          >
            Scorecard
          </button>
        </div>

        <button type="button" onClick={handleShare} style={{ height: 34, fontSize: '0.82rem' }}>
          {shareToast || 'Share Summary'}
        </button>
      </div>

      {(match.result_text || pom) && (
        <div
          className="card"
          style={{
            background: 'var(--primary-soft)',
            borderColor: 'var(--primary-border)',
            borderLeft: '4px solid var(--primary)',
            padding: '12px 16px',
            marginBottom: 0
          }}
        >
          {match.result_text && (
            <div style={{ fontWeight: 800, color: 'var(--primary)', fontSize: '0.95rem' }}>
              {match.result_text}
            </div>
          )}
          {pom && (
            <div
              className="muted"
              style={{ marginTop: match.result_text ? 4 : 0, fontSize: '0.84rem' }}
            >
              <strong style={{ color: 'var(--text)' }}>Player of the Match:</strong>{' '}
              {pom.name || findName(pom.playerId)}
              {pom.summary ? ` (${pom.summary})` : ''}
            </div>
          )}
        </div>
      )}

      {viewMode === 'live' ? (
        <div className="scoreboard">
          <div className="scoreboard-header">
            <div>
              <div className="scoreboard-meta">
                {match.title} • Innings {currentInnings.innings_number} • {match.overs_limit} Overs
                {meta?.isCompleted ? ' • Completed' : ' • Live'}
              </div>
              <div className="row" style={{ gap: 10 }}>
                <p className="scoreboard-team">
                  {currentInnings.batting_team_name || currentInnings.batting_short}
                </p>
                {meta?.isFreeHit && <span className="free-hit-badge">FREE HIT</span>}
              </div>
              <div className="score-big">
                {currentInnings.total_runs}/{currentInnings.wickets}
                <span className="score-overs">({currentInnings.overs} ov)</span>
              </div>
            </div>

            <div className="scoreboard-rates">
              <div className="rate-item">
                <span className="rate-label">CRR</span>
                <span className="rate-value">{crr}</span>
              </div>
              {target != null && (
                <>
                  <div className="rate-item">
                    <span className="rate-label">Target</span>
                    <span className="rate-value">{target}</span>
                  </div>
                  <div className="rate-item">
                    <span className="rate-label">RRR</span>
                    <span className="rate-value">{rrr ?? '—'}</span>
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="scoreboard-body">
            {target != null && runsNeeded != null && !match.result_text && (
              <div className="chase-banner">
                {runsNeeded === 0
                  ? 'Target reached!'
                  : `Need ${runsNeeded} run${runsNeeded === 1 ? '' : 's'} from ${remainingBalls} ball${
                      remainingBalls === 1 ? '' : 's'
                    }`}
              </div>
            )}

            {activeCrease && (
              <div className="crease-grid">
                <div className="crease-box striker">
                  <div className="crease-role">Striker *</div>
                  <div className="crease-name">{findName(activeCrease.strikerId)}</div>
                </div>
                <div className="crease-box">
                  <div className="crease-role">Non-Striker</div>
                  <div className="crease-name">{findName(activeCrease.nonStrikerId)}</div>
                </div>
                <div className="crease-box">
                  <div className="crease-role">Bowler</div>
                  <div className="crease-name">{findName(activeCrease.bowlerId)}</div>
                  {bowlerId && (
                    <div className="crease-sub">
                      {bowlerOvers} ov bowled
                      {meta?.maxOversPerBowler ? ` (max ${meta.maxOversPerBowler})` : ''}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
              <div>
                <div className="crease-role">Last 6 Balls</div>
                <div className="pills">
                  {lastSix.length === 0 ? (
                    <span className="muted">No deliveries bowled yet.</span>
                  ) : (
                    lastSix.map((d) => (
                      <span key={d.id} className={getBallClass(d)}>
                        {formatBall(d)}
                      </span>
                    ))
                  )}
                </div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <div className="crease-role">Current Partnership</div>
                <div className="crease-name" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {partnershipRuns} ({partnershipBalls}b)
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 14 }}>
          {scorecards.length > 0 && (
            <div className="row" style={{ gap: 8 }}>
              {[...scorecards].reverse().map((sc) => (
                <button
                  key={sc.inningsId}
                  type="button"
                  className={sc.inningsId === activeScorecard?.inningsId ? 'primary' : ''}
                  onClick={() => setSelectedInningsId(sc.inningsId)}
                >
                  {sc.battingShort} ({sc.inningsNumber === 1 ? '1st Inn' : '2nd Inn'})
                </button>
              ))}
            </div>
          )}

          {!activeScorecard ? (
            <div className="card">
              <p className="muted" style={{ margin: 0 }}>
                Scorecard will appear once the first ball is recorded.
              </p>
            </div>
          ) : (
            <div className="scoreboard">
              <div className="scoreboard-header" style={{ padding: '14px 20px' }}>
                <div style={{ fontWeight: 700, fontSize: '1rem' }}>
                  {activeScorecard.battingTeamName}{' '}
                  {activeScorecard.inningsNumber === 1 ? '1st Innings' : '2nd Innings'}
                </div>
                <div
                  style={{
                    fontWeight: 800,
                    fontSize: '1.15rem',
                    fontVariantNumeric: 'tabular-nums'
                  }}
                >
                  {activeScorecard.totalRuns}-{activeScorecard.wickets} ({activeScorecard.overs} Ov)
                </div>
              </div>

              <div style={{ paddingBottom: 10 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Batter</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>R</th>
                      <th style={{ textAlign: 'right' }}>B</th>
                      <th style={{ textAlign: 'right' }}>4s</th>
                      <th style={{ textAlign: 'right' }}>6s</th>
                      <th style={{ textAlign: 'right' }}>SR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeScorecard.batting.map((b) => (
                      <tr key={b.playerId}>
                        <td style={{ fontWeight: 600, color: 'var(--primary)' }}>
                          {b.name}
                          {!b.isOut && !b.isRetiredHurt ? ' *' : ''}
                        </td>
                        <td className="muted">{b.status}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{b.runs}</td>
                        <td style={{ textAlign: 'right' }}>{b.balls}</td>
                        <td style={{ textAlign: 'right' }}>{b.fours}</td>
                        <td style={{ textAlign: 'right' }}>{b.sixes}</td>
                        <td style={{ textAlign: 'right' }}>{b.strikeRate}</td>
                      </tr>
                    ))}
                    <tr>
                      <td colSpan={2} style={{ fontWeight: 600 }}>
                        Extras
                      </td>
                      <td colSpan={5} style={{ fontWeight: 600 }}>
                        {activeScorecard.extras.total}{' '}
                        <span className="muted" style={{ fontWeight: 400 }}>
                          (b {activeScorecard.extras.b}, lb {activeScorecard.extras.lb}, w{' '}
                          {activeScorecard.extras.w}, nb {activeScorecard.extras.nb}, p{' '}
                          {activeScorecard.extras.p || 0})
                        </span>
                      </td>
                    </tr>
                    <tr style={{ background: 'var(--surface-muted)' }}>
                      <td colSpan={2} style={{ fontWeight: 700 }}>
                        Total
                      </td>
                      <td colSpan={5} style={{ fontWeight: 800 }}>
                        {activeScorecard.totalRuns}-{activeScorecard.wickets}{' '}
                        <span className="muted" style={{ fontWeight: 500 }}>
                          ({activeScorecard.overs} Overs, RR: {activeScorecard.runRate})
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>

                {activeScorecard.yetToBat?.length > 0 && (
                  <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
                    <span style={{ fontWeight: 700, fontSize: '0.84rem' }}>Yet to Bat: </span>
                    <span className="muted">{activeScorecard.yetToBat.join(', ')}</span>
                  </div>
                )}

                {activeScorecard.fallOfWickets?.length > 0 && (
                  <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.84rem', marginBottom: 4 }}>
                      Fall of Wickets
                    </div>
                    <div className="muted" style={{ lineHeight: 1.6 }}>
                      {activeScorecard.fallOfWickets
                        .map(
                          (f) => `${f.wicketNumber}-${f.score} (${f.batterName}, ${f.overs} ov)`
                        )
                        .join(', ')}
                    </div>
                  </div>
                )}

                <table style={{ marginTop: 8 }}>
                  <thead>
                    <tr>
                      <th>Bowler</th>
                      <th style={{ textAlign: 'right' }}>O</th>
                      <th style={{ textAlign: 'right' }}>M</th>
                      <th style={{ textAlign: 'right' }}>R</th>
                      <th style={{ textAlign: 'right' }}>W</th>
                      <th style={{ textAlign: 'right' }}>ECON</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeScorecard.bowling.map((bw) => (
                      <tr key={bw.playerId}>
                        <td style={{ fontWeight: 600, color: 'var(--primary)' }}>{bw.name}</td>
                        <td style={{ textAlign: 'right' }}>{bw.overs}</td>
                        <td style={{ textAlign: 'right' }}>{bw.maidens ?? 0}</td>
                        <td style={{ textAlign: 'right' }}>{bw.runs}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{bw.wickets}</td>
                        <td style={{ textAlign: 'right' }}>{bw.economy}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}