export default function ViewerBoard({ matchState, players = [] }) {
  const match = matchState?.match;
  const currentInnings = matchState?.currentInnings;
  const recentDeliveries = matchState?.recentDeliveries || [];
  const activeCrease = matchState?.activeCrease;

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
        <h3>{match.title}</h3>
        <p className="muted" style={{ margin: 0 }}>
          Match is scheduled ({match.overs_limit} overs). Waiting for the scorer to start the 1st
          innings.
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
    const p = players.find((x) => Number(x.id) === Number(id));
    return p ? p.full_name : '—';
  };

  const lastSix = [...recentDeliveries].slice(0, 6).reverse();

  const formatBall = (d) => {
    if (d.is_wicket) return 'W';
    if (d.extra_type === 'WIDE') return `${Number(d.extra_runs || 1)}wd`;
    if (d.extra_type === 'NO_BALL') return `${Number(d.runs_off_bat || 0) + Number(d.extra_runs || 1)}nb`;
    if (d.extra_type === 'BYE') return `${Number(d.extra_runs || 1)}b`;
    if (d.extra_type === 'LEG_BYE') return `${Number(d.extra_runs || 1)}lb`;
    return String(d.runs_off_bat ?? 0);
  };

  const getBallClass = (d) => {
    if (d.is_wicket) return 'pill wicket';
    if (d.extra_type && d.extra_type !== 'NONE') return 'pill extra';
    if (Number(d.runs_off_bat) === 4 || Number(d.runs_off_bat) === 6) return 'pill boundary';
    return 'pill';
  };

  return (
    <div className="scoreboard">
      <div className="scoreboard-header">
        <div>
          <div className="scoreboard-meta">
            {match.title} • Innings {currentInnings.innings_number} • {match.overs_limit} Overs
          </div>
          <p className="scoreboard-team">
            {currentInnings.batting_team_name || currentInnings.batting_short}
          </p>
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
        {target != null && runsNeeded != null && (
          <div className="muted" style={{ fontWeight: 600, color: 'var(--primary)' }}>
            {runsNeeded === 0
              ? 'Target reached!'
              : `Need ${runsNeeded} run(s) from ${remainingBalls} ball(s)`}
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
            </div>
          </div>
        )}

        <div>
          <div className="crease-role">Recent Balls</div>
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
      </div>
    </div>
  );
}