import { useEffect, useState } from 'react';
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
  const [bootstrap, setBootstrap] = useState({ matches: [], teams: [], grounds: [], players: [] });
  const [selectedMatchId, setSelectedMatchId] = useState(null);
  const [matchState, setMatchState] = useState(null);
  const [apiOnline, setApiOnline] = useState(false);

  const [siteUnlocked, setSiteUnlocked] = useState(isSiteUnlocked());
  const [sitePwInput, setSitePwInput] = useState('');
  const [sitePwError, setSitePwError] = useState('');

  const [isAdmin, setIsAdmin] = useState(isAdminLoggedIn());

  async function loadBootstrap() {
    try {
      const data = await apiRequest('/api/bootstrap');
      setBootstrap(data);
      setApiOnline(true);
      if (!selectedMatchId && data.matches.length > 0) {
        setSelectedMatchId(data.matches[0].id);
      }
    } catch {
      setApiOnline(false);
    }
  }

  // Handle shareable viewer links (?match=<id>) and creator handoff links (?match=<id>&scorer=<token>)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const matchParam = Number(params.get('match') || 0);
    const scorerParam = params.get('scorer');

    if (matchParam) {
      setSelectedMatchId(matchParam);
      if (scorerParam) {
        saveCreatorToken(matchParam, scorerParam);
        setTab('scorer');
        window.history.replaceState({}, '', `/?match=${matchParam}`);
      } else {
        setTab('viewer');
      }
    }
    if (isSiteUnlocked()) {
      loadBootstrap();
    }
  }, []);

  // Poll live match state every 2 seconds (only when unlocked)
  useEffect(() => {
    if (!siteUnlocked || !selectedMatchId) {
      setMatchState(null);
      return;
    }

    let active = true;
    async function poll() {
      try {
        const data = await apiRequest(`/api/matches/${selectedMatchId}`);
        if (active) {
          setMatchState(data);
          setApiOnline(true);
        }
      } catch (err) {
        if (!active) return;
        if (String(err.message).toLowerCase().includes('not found')) {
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
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [siteUnlocked, selectedMatchId]);

  async function handleSiteLogin(e) {
    e.preventDefault();
    setSitePwError('');
    try {
      await apiRequest('/api/auth/site-login', {
        method: 'POST',
        body: JSON.stringify({ password: sitePwInput })
      });
      saveSitePassword(sitePwInput);
      setSiteUnlocked(true);
      setSitePwInput('');
      loadBootstrap();
    } catch (err) {
      setSitePwError(err.message || 'Incorrect site password.');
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
      <div className="app-shell" style={{ maxWidth: 420, marginTop: 80 }}>
        <form className="card" onSubmit={handleSiteLogin}>
          <h2 style={{ marginTop: 0 }}>Innings IQ</h2>
          <p className="muted" style={{ fontSize: 13 }}>
            Enter the site password to access Innings IQ.
          </p>
          <input
            type="password"
            placeholder="Enter site password"
            value={sitePwInput}
            onChange={(e) => setSitePwInput(e.target.value)}
            style={{ width: '100%', marginBottom: 10 }}
          />
          <button type="submit" className="primary" style={{ width: '100%' }}>
            Enter Site
          </button>
          {sitePwError && <p style={{ color: '#f87171', marginTop: 10 }}>{sitePwError}</p>}
        </form>
      </div>
    );
  }

  const canScoreSelected = selectedMatchId ? (hasCreatorToken(selectedMatchId) || isAdmin) : false;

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
        <button className={tab === 'schedule' ? 'active' : ''} onClick={() => setTab('schedule')}>
          Schedule &amp; Teams
        </button>
        <button className={tab === 'viewer' ? 'active' : ''} onClick={() => setTab('viewer')}>
          Live Scoreboard
        </button>
        <button className={tab === 'scorer' ? 'active' : ''} onClick={() => setTab('scorer')}>
          {canScoreSelected ? 'Scorer Console' : 'Scorer Console 🔒'}
        </button>
        <button className={tab === 'stats' ? 'active' : ''} onClick={() => setTab('stats')}>
          Career Stats &amp; DLS
        </button>
      </div>

      {tab === 'schedule' && (
        <ScheduleView
          bootstrap={bootstrap}
          onRefresh={loadBootstrap}
          onOpenViewer={(id) => {
            setSelectedMatchId(id);
            setTab('viewer');
          }}
          onOpenScorer={(id) => {
            setSelectedMatchId(id);
            setTab('scorer');
          }}
        />
      )}
      {tab === 'viewer' && <ViewerBoard matchState={matchState} />}
      {tab === 'scorer' && (
        <ScorerConsole
          matchState={matchState}
          players={bootstrap.players}
          onStateUpdate={setMatchState}
          onMatchTerminated={handleMatchTerminated}
          onOpenViewer={(id) => {
            setSelectedMatchId(id);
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