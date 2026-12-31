import { useCallback, useEffect, useState } from 'react';
import {
  apiRequest,
  hasCreatorToken,
  saveCreatorToken,
  isSiteUnlocked,
  saveSitePassword,
  isAdminLoggedIn,
  saveAdminPassword,
  clearAdminPassword
} from './api.js';
import ScheduleView from './components/ScheduleView.jsx';
import ViewerBoard from './components/ViewerBoard.jsx';
import ScorerConsole from './components/ScorerConsole.jsx';
import StatsAndDls from './components/StatsAndDls.jsx';

export default function App() {
  const [tab, setTab] = useState('schedule');
  const [viewerMode, setViewerMode] = useState('live');
  const [bootstrap, setBootstrap] = useState({ matches: [], teams: [], grounds: [], players: [] });
  const [selectedMatchId, setSelectedMatchId] = useState(null);
  const [matchState, setMatchState] = useState(null);
  const [apiOnline, setApiOnline] = useState(false);

  const [siteUnlocked, setSiteUnlocked] = useState(isSiteUnlocked());
  const [sitePwInput, setSitePwInput] = useState('');
  const [sitePwError, setSitePwError] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);

  const [isAdmin, setIsAdmin] = useState(isAdminLoggedIn());

  const loadBootstrap = useCallback(async () => {
    try {
      const data = await apiRequest('/api/bootstrap');
      setBootstrap(data);
      setApiOnline(true);
      setSelectedMatchId((prev) => prev ?? (data.matches?.[0]?.id ?? null));
    } catch (err) {
      if (err?.status === 401) {
        setSiteUnlocked(false);
      }
      setApiOnline(false);
    }
  }, []);

  // Handle shareable viewer links (?match=<id>) and creator handoff links (?match=<id>&scorer=<token>)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const matchParam = Number(params.get('match') || 0);
    const scorerParam = params.get('scorer');

    if (matchParam > 0) {
      setSelectedMatchId(matchParam);
      if (scorerParam) {
        saveCreatorToken(matchParam, scorerParam);
        setTab('scorer');
        window.history.replaceState({}, '', `/?match=${matchParam}`);
      } else {
        setViewerMode('live');
        setTab('viewer');
      }
    }
    if (isSiteUnlocked()) {
      loadBootstrap();
    }
  }, [loadBootstrap]);

  // Poll live match state every 2 seconds (only when unlocked and tab is visible)
  useEffect(() => {
    if (!siteUnlocked || !selectedMatchId) {
      setMatchState(null);
      return;
    }

    let active = true;
    async function poll() {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const data = await apiRequest(`/api/matches/${selectedMatchId}`);
        if (active) {
          setMatchState(data);
          setApiOnline(true);
        }
      } catch (err) {
        if (!active) return;
        if (err?.status === 401) {
          setSiteUnlocked(false);
          return;
        }
        const msg = String(err.message || '').toLowerCase();
        if (err?.status === 404 || msg.includes('not found')) {
          setSelectedMatchId(null);
          setMatchState(null);
          setTab('schedule');
          loadBootstrap();
        } else {
          setApiOnline(false);
        }
      }
    }

    poll();
    const timer = setInterval(poll, 2000);
    const onVisibility = () => {
      if (!document.hidden) poll();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [siteUnlocked, selectedMatchId, loadBootstrap]);

  async function handleSiteLogin(e) {
    e.preventDefault();
    setSitePwError('');
    setPwBusy(true);
    try {
      await apiRequest('/api/auth/site-login', {
        method: 'POST',
        body: JSON.stringify({ password: sitePwInput })
      });
      saveSitePassword(sitePwInput);
      setSiteUnlocked(true);
      setSitePwInput('');
      await loadBootstrap();
    } catch (err) {
      setSitePwError(err.message || 'Incorrect site password.');
    } finally {
      setPwBusy(false);
    }
  }

  async function handleAdminToggle() {
    if (isAdmin) {
      clearAdminPassword();
      setIsAdmin(false);
      return;
    }
    const pw = window.prompt('Enter Owner/Admin password:');
    if (!pw) return;
    try {
      await apiRequest('/api/auth/admin-login', {
        method: 'POST',
        body: JSON.stringify({ password: pw })
      });
      saveAdminPassword(pw);
      setIsAdmin(true);
    } catch (err) {
      window.alert(err.message || 'Incorrect admin password.');
    }
  }

  async function handleMatchTerminated(deletedId) {
    if (Number(selectedMatchId) === Number(deletedId)) {
      setSelectedMatchId(null);
      setMatchState(null);
    }
    setTab('schedule');
    await loadBootstrap();
  }

  if (!siteUnlocked) {
    return (
      <div className="auth-shell">
        <div className="auth-card">
          <div className="auth-header">
            <img
              src="/Logo_InningsIQ.png"
              alt="Innings IQ — Cricket Analytics"
              className="auth-logo"
            />
            <h1>Innings IQ</h1>
            <p>Live Cricket Scoring &amp; Career Analytics</p>
          </div>
          <form className="auth-body" onSubmit={handleSiteLogin}>
            <label>
              Access Password
              <div className="pw-field">
                <input
                  type={showPw ? 'text' : 'password'}
                  placeholder="Enter site password"
                  value={sitePwInput}
                  onChange={(e) => setSitePwInput(e.target.value)}
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="pw-toggle"
                  onClick={() => setShowPw((v) => !v)}
                  aria-label={showPw ? 'Hide password' : 'Show password'}
                >
                  {showPw ? 'Hide' : 'Show'}
                </button>
              </div>
            </label>
            {sitePwError && <p className="auth-error">{sitePwError}</p>}
            <button type="submit" className="primary auth-submit" disabled={pwBusy}>
              {pwBusy ? 'Verifying...' : 'Sign In to Innings IQ'}
            </button>
          </form>
          <div className="auth-footer">Protected workspace • Made by adt&amp;co.</div>
        </div>
      </div>
    );
  }

  const canScoreSelected = selectedMatchId ? hasCreatorToken(selectedMatchId) || isAdmin : false;

  return (
    <div className="app-shell">
      <div className="topbar">
        <div className="brand">
          <h1>Innings IQ</h1>
          <p>Live ball-by-ball cricket scoring &amp; career stats</p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" onClick={handleAdminToggle}>
            {isAdmin ? 'Admin Mode: ON (Lock)' : 'Admin Login'}
          </button>
          <span className={`badge ${apiOnline ? 'live' : 'off'}`}>
            {apiOnline ? 'LIVE SYNC ON' : 'RECONNECTING'}
          </span>
        </div>
      </div>

      <div className="tabs">
        <button
          type="button"
          className={tab === 'schedule' ? 'active' : ''}
          onClick={() => setTab('schedule')}
        >
          Schedule &amp; Teams
        </button>
        <button
          type="button"
          className={tab === 'viewer' ? 'active' : ''}
          onClick={() => setTab('viewer')}
        >
          Live Scoreboard
        </button>
        <button
          type="button"
          className={tab === 'scorer' ? 'active' : ''}
          onClick={() => setTab('scorer')}
        >
          {canScoreSelected ? 'Scorer Console' : 'Scorer Console 🔒'}
        </button>
        <button
          type="button"
          className={tab === 'stats' ? 'active' : ''}
          onClick={() => setTab('stats')}
        >
          Career Stats &amp; DLS
        </button>
      </div>

      {tab === 'schedule' && (
        <ScheduleView
          bootstrap={bootstrap}
          onRefresh={loadBootstrap}
          onOpenViewer={(id) => {
            setSelectedMatchId(id);
            setViewerMode('live');
            setTab('viewer');
          }}
          onOpenScorecard={(id) => {
            setSelectedMatchId(id);
            setViewerMode('scorecard');
            setTab('viewer');
          }}
          onOpenScorer={(id) => {
            setSelectedMatchId(id);
            setTab('scorer');
          }}
        />
      )}
      {tab === 'viewer' && (
        <ViewerBoard
          matchState={matchState}
          players={bootstrap.players}
          initialView={viewerMode}
        />
      )}
      {tab === 'scorer' && (
        <ScorerConsole
          matchState={matchState}
          players={bootstrap.players}
          onStateUpdate={setMatchState}
          onMatchTerminated={handleMatchTerminated}
          onOpenViewer={(id) => {
            setSelectedMatchId(id);
            setViewerMode('live');
            setTab('viewer');
          }}
        />
      )}
      {tab === 'stats' && <StatsAndDls />}

      <footer className="muted" style={{ marginTop: 28, textAlign: 'center', fontSize: 12 }}>
        Made by adt&amp;co.
      </footer>
    </div>
  );
}