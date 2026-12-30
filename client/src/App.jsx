import React, { useState, useEffect, createContext, useContext } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Link, NavLink, useNavigate, useParams, useLocation, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import QRCode from 'qrcode';

const API = import.meta.env.VITE_API_URL || '/api';
const Ni = 36e5;

const Qe = {
  electrical: ['Fan, light or switch', 'Electrical'],
  wifi: ['Wifi or network', 'IT'],
  ac: ['AC or cooling', 'Maintenance'],
  washroom: ['Washroom', 'Housekeeping'],
  cleaning: ['Cleaning', 'Housekeeping'],
  garbage: ['Garbage', 'Housekeeping'],
  plumbing: ['Water or plumbing', 'Plumbing'],
  furniture: ['Room essentials (bed, lock, furniture)', 'Maintenance'],
  food: ['Food or mess', 'Food services'],
  occupancy: ['Room occupancy', 'Administration'],
  general: ['General', 'Administration']
};

const qe = {
  hostel: { label: 'Hostel or PG', noun: 'hostel or PG', unit: 'Room', skip: [] },
  college: { label: 'College', noun: 'college', unit: 'Room', skip: [] },
  hospital: { label: 'Hospital', noun: 'hospital', unit: 'Ward or room', skip: [] },
  apartment: { label: 'Apartment', noun: 'apartment', unit: 'Flat', skip: ['food', 'occupancy'] },
  office: { label: 'Office', noun: 'office', unit: 'Room or cabin', skip: [] }
};

const Qa = ['Corridor', 'Washroom', 'Canteen or mess', 'Lift or stairs', 'Reception', 'Terrace or parking', 'Other common area'];
const jn = ['Reported', 'Assigned', 'In progress', 'Fixed', 'Closed'];
const Po = { occupied: 'Occupied', vacant: 'Vacant', maint: 'Under maintenance' };

const ROOM_LIMITS = {
  hostel: 4,
  college: 60,
  apartment: 10,
  office: 4,
  hospital: { ward: 10, room: 2 }
};
const getRoomLimit = (orgType, roomKind) => {
  if (orgType === 'hospital') return ROOM_LIMITS.hospital[roomKind === 'ward' ? 'ward' : 'room'];
  return ROOM_LIMITS[orgType] || 0;
};
const getUnitLabel = (orgType, roomKind) => {
  if (orgType === 'hospital') return roomKind === 'ward' ? 'Ward' : 'Room';
  if (orgType === 'apartment') return 'Flat';
  if (orgType === 'office') return 'Cabin';
  return 'Room';
};
const getAllowedCats = org => Object.keys(Qe).filter(k => !qe[org.type].skip.includes(k));
const normName = s => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const roomNum = (f, r) => String(f * 100 + r);
const floorRooms = (org, f) => Array.from({ length: org.rooms }, (_, i) => roomNum(f, i + 1));
const locText = (r, org) => r.common ? `Floor ${r.floor}, ${r.area}` : `Floor ${r.floor}, ${qe[org.type].unit.toLowerCase()} ${r.room}`;
const timeAgo = t => {
  const m = Math.floor((Date.now() - t) / 6e4);
  if (m < 60) return Math.max(m, 1) + ' min ago';
  const h = Math.floor(m / 60);
  return h < 24 ? h + ' h ago' : Math.floor(h / 24) + ' d ago';
};
const fmtDate = t => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const fmtDuration = ms => {
  const mins = Math.round(ms / 6e4);
  if (mins < 60) return `${Math.max(mins, 1)} min`;
  const hrs = ms / Ni;
  if (hrs < 24) return `${hrs.toFixed(1).replace(/\.0$/, '')} h`;
  return `${(hrs / 24).toFixed(1).replace(/\.0$/, '')} d`;
};
const isOverdue = r => r.status < 3 && Date.now() - r.t > (r.urgent ? 6 : 48) * Ni;

const AppCtx = createContext(null);
const useApp = () => useContext(AppCtx);

function AppProvider({ children }) {
  const [orgs, setOrgs] = useState([]);
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('urbix_user')); } catch { return null; }
  });
  const [reports, setReports] = useState([]);
  const [reportsLoadedFor, setReportsLoadedFor] = useState(null);
  const [toast, setToast] = useState('');

  useEffect(() => {
    axios.get(`${API}/orgs`).then(res => setOrgs(res.data)).catch(console.error);
  }, []);

  useEffect(() => {
    if (!user) { setReports([]); return; }
    localStorage.setItem('urbix_user', JSON.stringify(user));
    const fetchReports = () => {
      axios.get(`${API}/reports/${user.org}`)
        .then(res => {
          setReports(res.data);
          setReportsLoadedFor(user.org);
        })
        .catch(err => {
          console.error(err);
          setReportsLoadedFor(user.org);
        });
    };
    fetchReports();
    const id = setInterval(fetchReports, 15000);
    return () => clearInterval(id);
  }, [user]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(''), 2500);
    return () => clearTimeout(id);
  }, [toast]);

  const org = user && orgs.find(o => o.id === user.org) || null;
  const staff = user?.role === 'staff';
  const list = user ? reports : [];
  const reportsLoaded = !!(user && reportsLoadedFor === user.org);

  const login = async (email, pw) => {
    try {
      const res = await axios.post(`${API}/auth/login`, { email, pw });
      setUser(res.data);
      return '';
    } catch (err) {
      return err.response?.data?.error || 'Login failed';
    }
  };

  const signup = async payload => {
    try {
      const res = await axios.post(`${API}/auth/signup`, payload);
      setOrgs(res.data.orgs);
      setUser(res.data.user);
      return null;
    } catch (err) {
      return {
        field: err.response?.data?.field || 'email',
        error: err.response?.data?.error || 'Signup failed'
      };
    }
  };

  const logout = () => {
    localStorage.removeItem('urbix_user');
    setReportsLoadedFor(null);
    setUser(null);
  };

  const addReport = async data => {
    try {
      const res = await axios.post(`${API}/reports`, {
        ...data,
        org: user.org,
        by: user.email,
        byName: user.name
      });
      setReports(prev => [res.data, ...prev]);
      setToast(res.data.aiEmail?.sent
        ? `Report ${res.data.id} submitted & AI email sent to admin`
        : `Report ${res.data.id} submitted`);
      return res.data.id;
    } catch (err) {
      setToast(err.response?.data?.error || 'Failed to submit report. Please try again.');
      return null;
    }
  };

  const vote = async id => {
    try {
      const res = await axios.put(`${API}/reports/${id}/vote`, { email: user.email });
      setReports(prev => prev.map(r => r.id === id ? res.data : r));
    } catch (err) {
      setToast(err.response?.data?.error || 'Failed to update vote. Please try again.');
    }
  };

  const setStatus = async (id, status, note = '', assignee) => {
    try {
      const res = await axios.put(`${API}/reports/${id}/status`, { status, note, assignee });
      setReports(prev => prev.map(r => r.id === id ? res.data : r));
      setToast(`${id} marked ${jn[status].toLowerCase()}`);
    } catch (err) {
      setToast(err.response?.data?.error || 'Failed to update status. Please try again.');
    }
  };

  const confirmFix = (id, ok) => {
    setStatus(id, ok ? 4 : 2, ok ? 'Confirmed fixed by reporter.' : 'Reopened by reporter: still not fixed.');
  };

  const setOcc = async (room, status) => {
    try {
      const res = await axios.put(`${API}/orgs/${user.org}/occ`, { room, status });
      setOrgs(prev => prev.map(o => o.id === user.org ? res.data : o));
    } catch (err) {
      setToast(err.response?.data?.error || 'Failed to update occupancy. Please try again.');
    }
  };

  return (
    <AppCtx.Provider value={{ orgs, user, org, staff, list, reportsLoaded, toast, login, signup, logout, addReport, vote, setStatus, confirmFix, setOcc }}>
      {children}
    </AppCtx.Provider>
  );
}

function Logo({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
      <rect x="1" y="1" width="8" height="8" fill="currentColor" />
      <rect x="11" y="1" width="8" height="8" fill="currentColor" />
      <rect x="1" y="11" width="8" height="8" fill="currentColor" />
      <rect x="11" y="11" width="8" height="8" fill="#C98A2B" />
    </svg>
  );
}

const DEMOS = [
  ['Hostel student', 'student@urbix.demo'],
  ['Hostel warden', 'warden@urbix.demo'],
  ['Patient', 'patient@urbix.demo'],
  ['Hospital admin', 'hospital@urbix.demo'],
  ['College student', 'college.student@urbix.demo'],
  ['College admin', 'college@urbix.demo'],
  ['Apartment resident', 'flat@urbix.demo'],
  ['Apartment manager', 'manager@urbix.demo'],
  ['Office employee', 'employee@urbix.demo'],
  ['Office admin', 'office@urbix.demo']
];

function AuthPage() {
  const { user, orgs, login, signup } = useApp();
  const location = useLocation();
  const [tab, setTab] = useState('in');
  const [f, setF] = useState({ name: '', email: '', pw: '', role: 'occupant', type: 'hostel', spaceName: '', floors: '4', rooms: '8', room: '', roomKind: 'room' });
  const [err, setErr] = useState({});
  const [roomInfo, setRoomInfo] = useState({ orgId: '', counts: {}, kinds: {} });

  const g = f.spaceName.trim().replace(/\s+/g, ' ');
  const foundOrg = orgs.find(o => normName(o.name) === g.toLowerCase());
  const w = foundOrg ? foundOrg.type : f.type;
  const p = qe[w].noun;
  const d = getUnitLabel(w, f.roomKind);
  const foundOrgId = foundOrg?.id || '';

  useEffect(() => {
    if (tab !== 'up' || f.role !== 'occupant' || !foundOrgId) return;
    let active = true;
    axios.get(`${API}/orgs/${foundOrgId}/rooms`)
      .then(res => { if (active) setRoomInfo({ orgId: foundOrgId, counts: res.data.counts || {}, kinds: res.data.kinds || {} }); })
      .catch(() => {});
    return () => { active = false; };
  }, [tab, f.role, foundOrgId]);

  const from = location.state?.from;
  const nextPath = (typeof from === 'string' && from.startsWith('/') && !from.startsWith('//')) ? from : '/';
  if (user) return <Navigate to={nextPath} replace />;

  const set = k => e => setF({ ...f, [k]: e.target.value });
  const cleanRoom = f.room.trim().replace(/\s+/g, ' ');
  const currentInfo = roomInfo.orgId === foundOrgId ? roomInfo : { counts: {}, kinds: {} };
  const occupiedInRoom = (foundOrg && cleanRoom) ? (currentInfo.counts[cleanRoom] || 0) : 0;
  const effectiveKind = (w === 'hospital' && currentInfo.kinds[cleanRoom] === 'room') ? 'room' : f.roomKind;
  const maxCap = getRoomLimit(w, effectiveKind);
  const unitLabel = getUnitLabel(w, effectiveKind);
  const roomFull = !!(foundOrg && f.role === 'occupant' && cleanRoom && maxCap && occupiedInRoom >= maxCap);
  const roomFullMsg = roomFull
    ? `${unitLabel} ${cleanRoom} is full (${occupiedInRoom}/${maxCap}). Please choose another ${unitLabel.toLowerCase()}.`
    : '';

  const submit = async e => {
    e.preventDefault();
    const errs = {};
    const em = f.email.trim().toLowerCase();
    if (tab === 'in') {
      if (!em) errs.email = 'Enter your email address.';
      else {
        const msg = await login(em, f.pw);
        if (msg) errs.pw = msg;
      }
    } else {
      if (f.name.trim().length < 2) errs.name = 'Enter your full name.';
      if (!/^\S+@\S+\.\S+$/.test(em)) errs.email = 'Enter a valid email address.';
      if (f.pw.length < 6) errs.pw = 'Use at least 6 characters.';
      if (g.length < 3) errs.spaceName = `Enter the name of your ${p}.`;
      if (!foundOrg) {
        const fl = Number(f.floors);
        const rm = Number(f.rooms);
        if (!Number.isInteger(fl) || fl < 1 || fl > 20) errs.floors = 'Enter a whole number of floors from 1 to 20.';
        if (!Number.isInteger(rm) || rm < 1 || rm > 50) errs.rooms = 'Enter a whole number of rooms per floor from 1 to 50.';
      }
      if (roomFull) errs.room = roomFullMsg;
      if (!Object.keys(errs).length) {
        const res = await signup({ ...f, orgId: foundOrg?.id, type: w });
        if (res?.error) errs[res.field || 'email'] = res.error;
      }
    }
    setErr(errs);
  };

  return (
    <div id="auth">
      <aside className="ap">
        <div className="brand"><Logo size={24} />Urbix</div>
        <div>
          <h1>Every floor. Every room. One place to report.</h1>
          <p>Urbix helps colleges, hostels, hospitals, apartments and offices report and fix everyday issues such as fans, wifi, washrooms, cleaning and food, floor by floor and room by room.</p>
          <ol>
            <li><b>01</b>Report an issue with its floor and room</li>
            <li><b>02</b>AI classifies it and notifies the facility admin</li>
            <li><b>03</b>You confirm when it is actually fixed</li>
          </ol>
        </div>
      </aside>
      <section className="af">
        <div>
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'in'} onClick={() => { setTab('in'); setErr({}); }}>Sign in</button>
            <button role="tab" aria-selected={tab === 'up'} onClick={() => { setTab('up'); setErr({}); }}>Create account</button>
          </div>
          <form onSubmit={submit} noValidate>
            {tab === 'up' && (
              <label>Full name<input value={f.name} onChange={set('name')} /><span className="err">{err.name}</span></label>
            )}
            <label>Email<input type="email" value={f.email} onChange={set('email')} /><span className="err">{err.email}</span></label>
            <label>{tab === 'up' ? 'Password (6 or more characters)' : 'Password'}<input type="password" value={f.pw} onChange={set('pw')} /><span className="err">{err.pw}</span></label>
            {tab === 'up' && (
              <>
                <div className="seg">
                  <button type="button" aria-pressed={f.role === 'occupant'} onClick={() => setF({ ...f, role: 'occupant' })}>I live or work here</button>
                  <button type="button" aria-pressed={f.role === 'staff'} onClick={() => setF({ ...f, role: 'staff' })}>I manage facilities</button>
                </div>
                <label>Type of space
                  <select value={w} onChange={set('type')} disabled={!!foundOrg}>
                    {Object.entries(qe).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                </label>
                <label>Name of your {p}
                  <input list="spaces" value={f.spaceName} onChange={set('spaceName')} placeholder={`Enter your ${p} name`} />
                  <datalist id="spaces">{orgs.filter(o => o.type === w).map(o => <option key={o.id} value={o.name} />)}</datalist>
                  <span className="err">{err.spaceName}</span>
                </label>
                {!foundOrg && (
                  <>
                    <label>Number of floors<input type="number" min={1} max={20} value={f.floors} onChange={set('floors')} /><span className="err">{err.floors}</span></label>
                    <label>Rooms per floor<input type="number" min={1} max={50} value={f.rooms} onChange={set('rooms')} /><span className="err">{err.rooms}</span></label>
                  </>
                )}
                {f.role === 'occupant' && (
                  <>
                    {w === 'hospital' && (
                      <div className="seg">
                        <button type="button" aria-pressed={f.roomKind === 'room'} onClick={() => { setF({ ...f, roomKind: 'room' }); setErr({ ...err, room: '' }); }}>Private room (max 2)</button>
                        <button type="button" aria-pressed={f.roomKind === 'ward'} onClick={() => { setF({ ...f, roomKind: 'ward' }); setErr({ ...err, room: '' }); }}>Ward (max 10)</button>
                      </div>
                    )}
                    <label>Your {d.toLowerCase()} number (optional, max {getRoomLimit(w, f.roomKind)})
                      <input value={f.room} onChange={e => { setF({ ...f, room: e.target.value }); setErr({ ...err, room: '' }); }} placeholder="For example 304" />
                      <span className="err">{err.room || roomFullMsg}</span>
                    </label>
                  </>
                )}
              </>
            )}
            <button className="btn p" style={{ width: '100%' }} disabled={tab === 'up' && roomFull}>{tab === 'in' ? 'Sign in' : 'Create account'}</button>
            {tab === 'in' && (
              <p className="demo">
                Demo accounts (password <code>urbix123</code>):{' '}
                {DEMOS.map(([label, em], i) => (
                  <span key={em}>{i > 0 && ' · '}<button type="button" className="lnk" onClick={() => { setF({ ...f, email: em, pw: 'urbix123' }); setErr({}); }}>{label}</button></span>
                ))}
              </p>
            )}
          </form>
        </div>
      </section>
    </div>
  );
}

const StatusBadge = ({ n }) => <span className={`bd s${n}`}>{jn[n]}</span>;
const UrgentBadge = () => <span className="urg">Urgent</span>;

function VoteBtn({ r }) {
  const { user, vote } = useApp();
  const myEmail = (user?.email || '').trim().toLowerCase();
  const isMine = (r.by || '').trim().toLowerCase() === myEmail;
  const on = r.voters.some(v => v.toLowerCase() === myEmail);
  if (isMine) {
    return (
      <span className="vote" style={{ opacity: 0.65, cursor: 'default' }} title="You cannot upvote your own report">
        <i className="ar" />{r.voters.length}
      </span>
    );
  }
  return (
    <button type="button" className={`vote${on ? ' on' : ''}`} onClick={() => vote(r.id)} aria-pressed={on}>
      <i className="ar" />{on ? 'You too' : 'Me too'} · {r.voters.length}
    </button>
  );
}

function IssueRow({ r }) {
  const { org } = useApp();
  if (!org) return null;
  return (
    <div className="row">
      <div className="rm">
        <span className="id">{r.id}</span>
        <Link className="rt" to={`/issues/${r.id}`}>{r.title}</Link>
        {r.urgent && <UrgentBadge />}
        <div className="sub">{Qe[r.cat][0]} · {locText(r, org)} · {timeAgo(r.t)}</div>
      </div>
      <div className="rr">
        <StatusBadge n={r.status} />
        {isOverdue(r) && <em className="od">Overdue</em>}
        <VoteBtn r={r} />
      </div>
    </div>
  );
}

function OverviewPage() {
  const { user, org, staff, list } = useApp();
  if (!org) return <p className="empty">Loading workspace...</p>;

  const open = list.filter(r => r.status < 3);
  const count = s => list.filter(r => r.status === s).length;
  const hr = new Date().getHours();
  const greet = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';

  if (staff) {
    const newReports = open.filter(r => r.status === 0);
    const byFloor = Array.from({ length: org.floors }, (_, i) => [i + 1, open.filter(r => r.floor === i + 1).length]).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const maxF = Math.max(1, ...byFloor.map(x => x[1]));
    const urgentList = [...open].sort((a, b) => isOverdue(b) - isOverdue(a) || b.urgent - a.urgent || a.t - b.t).slice(0, 4);
    const stats = [
      ['New, not assigned', count(0)],
      ['In progress', count(1) + count(2)],
      ['Overdue or urgent', open.filter(r => isOverdue(r) || r.urgent).length],
      ['Awaiting confirmation', count(3)]
    ];
    const totalReports = list.length;
    const fixedReports = list.filter(r => r.status === 3 || r.status === 4).length;
    const fixedPct = totalReports ? `${Math.round((fixedReports / totalReports) * 100)}%` : 'No data yet';
    const catCounts = Object.entries(
      list.reduce((acc, r) => { acc[r.cat] = (acc[r.cat] || 0) + 1; return acc; }, {})
    ).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const maxCat = Math.max(1, ...catCounts.map(x => x[1]));
    const fixDurations = list
      .map(r => {
        const fixedEntry = (r.hist || []).find(h => h.s === 3);
        return fixedEntry && fixedEntry.t >= r.t ? fixedEntry.t - r.t : null;
      })
      .filter(ms => ms !== null);
    const avgFixText = fixDurations.length
      ? fmtDuration(fixDurations.reduce((a, b) => a + b, 0) / fixDurations.length)
      : 'No data yet';
    return (
      <>
        <div className="ph">
          <div>
            <h1>{greet}, {user.name.split(' ').pop()}</h1>
            <p className="mut">Open issues in {org.name}, most urgent first.</p>
          </div>
        </div>
        {newReports.length > 0 && (
          <div className="note">
            <b>New Report Alert:</b> {newReports.length} newly filed {newReports.length === 1 ? 'report requires' : 'reports require'} admin review ({newReports[0].id}: {newReports[0].title}). <Link to={`/issues/${newReports[0].id}`}>Open &amp; view AI email dispatch</Link>.
          </div>
        )}
        <div className="figs">{stats.map(([l, v]) => <div key={l}><b>{v}</b><span>{l}</span></div>)}</div>
        <div className="two">
          <section><h2>Needs attention</h2>{urgentList.length ? urgentList.map(r => <IssueRow key={r.id} r={r} />) : <p className="empty">No open issues.</p>}</section>
          <section>
            <h2>Floors with the most open issues</h2>
            {byFloor.map(([fl, c]) => (
              <div className="row" key={fl}>
                <div style={{ flex: 1 }}><Link className="rt" to="/floors">Floor {fl}</Link><div className="bar2"><i style={{ width: `${(c / maxF) * 100}%` }} /></div></div>
                <b>{c}</b>
              </div>
            ))}
          </section>
        </div>
        <section style={{ marginTop: 28 }}>
          <h2>Statistics</h2>
          <div className="figs" style={{ borderTop: 0, marginBottom: 20 }}>
            <div><b>{totalReports}</b><span>Total reports</span></div>
            <div><b>{fixedReports}</b><span>Fixed reports</span></div>
            <div><b>{fixedPct}</b><span>Percentage fixed</span></div>
            <div><b>{avgFixText}</b><span>Average fix time</span></div>
          </div>
          <h2>Top 5 categories</h2>
          {catCounts.length ? catCounts.map(([k, c]) => (
            <div className="row" key={k}>
              <div style={{ flex: 1 }}>
                <span>{Qe[k]?.[0] || k}</span>
                <div className="bar2"><i style={{ width: `${(c / maxCat) * 100}%` }} /></div>
              </div>
              <b>{c}</b>
            </div>
          )) : <p className="empty">No data yet</p>}
        </section>
      </>
    );
  }

  const mine = list.filter(r => r.by === user.email);
  const toConfirm = mine.filter(r => r.status === 3);
  const shared = [...open].sort((a, b) => b.voters.length - a.voters.length).slice(0, 4);
  const stats = [
    ['Your open reports', mine.filter(r => r.status < 3).length],
    ['Waiting for your confirmation', toConfirm.length],
    ['Open issues', open.length]
  ];

  return (
    <>
      <div className="ph">
        <div>
          <h1>{greet}, {user.name.split(' ')[0]}</h1>
          <p className="mut">Report problems in {org.name} and follow them until they are fixed.</p>
        </div>
        <Link className="btn p" to="/report">Report an issue</Link>
      </div>
      {toConfirm.length > 0 && (
        <div className="note">{toConfirm.length === 1 ? 'One of your reports is marked fixed.' : `${toConfirm.length} of your reports are marked fixed.`} <Link to={`/issues/${toConfirm[0].id}`}>Confirm that it is resolved</Link>.</div>
      )}
      <div className="figs">{stats.map(([l, v]) => <div key={l}><b>{v}</b><span>{l}</span></div>)}</div>
      <div className="two">
        <section><h2>Your recent reports</h2>{mine.length ? [...mine].sort((a, b) => b.t - a.t).slice(0, 4).map(r => <IssueRow key={r.id} r={r} />) : <p className="empty">You have not reported anything yet. <Link to="/report">Report an issue</Link>.</p>}</section>
        <section><h2>Issues that need support</h2>{shared.length ? shared.map(r => <IssueRow key={r.id} r={r} />) : <p className="empty">No open issues.</p>}</section>
      </div>
    </>
  );
}

function ReportPage() {
  const { user, org, orgs, staff, list, addReport, logout } = useApp();
  const [searchParams] = useSearchParams();
  if (!org) return null;
  const qpOrg = (searchParams.get('org') || '').trim();
  const qpFloor = searchParams.get('floor') || '';
  const qpRoom = searchParams.get('room') || '';
  if (qpOrg && qpOrg !== org.id) {
    const targetOrg = orgs.find(o => o.id === qpOrg);
    return (
      <div className="note" style={{ marginTop: 12 }}>
        <b>Wrong organization</b>
        <p style={{ margin: '6px 0 12px' }}>
          This QR code is for <b>{targetOrg ? targetOrg.name : 'another organization'}</b>, but you are signed in to <b>{org.name}</b>.
        </p>
        <button type="button" className="btn p" onClick={logout}>
          Sign out &amp; switch account
        </button>
      </div>
    );
  }
  if (staff) return <Navigate to="/" replace />;
  return <ReportForm key={`${org.id}-${qpFloor}-${qpRoom}`} user={user} org={org} list={list} addReport={addReport} qpFloor={qpFloor} qpRoom={qpRoom} />;
}

function ReportForm({ user, org, list, addReport, qpFloor, qpRoom }) {
  const nav = useNavigate();
  const unit = qe[org.type].unit;
  const userFl = user.room ? Math.floor(+user.room / 100) : 0;
  const validUserRoom = userFl >= 1 && userFl <= org.floors && floorRooms(org, userFl).includes(user.room);
  const parsedFl = Number(qpFloor);
  const validQpFloor = qpFloor !== '' && Number.isInteger(parsedFl) && parsedFl >= 1 && parsedFl <= org.floors;
  const initFloor = validQpFloor ? parsedFl : (validUserRoom ? userFl : 1);
  const cleanQpRoom = qpRoom.trim();
  const validQpRoom = !!(cleanQpRoom && floorRooms(org, initFloor).includes(cleanQpRoom));
  const initRoom = validQpRoom ? cleanQpRoom : (validUserRoom && initFloor === userFl ? user.room : roomNum(initFloor, 1));
  const [f, setF] = useState({
    cat: getAllowedCats(org)[0], title: '', desc: '',
    floor: initFloor,
    mode: 'room', room: initRoom, area: Qa[0], urgent: false
  });
  const [err, setErr] = useState({});
  const [aiNote, setAiNote] = useState('');
  const [aiLoading, setAiLoading] = useState(false);

  const userRoom = (user.room || '').trim().replace(/\s+/g, ' ');
  const isOtherRoom = !!(userRoom && f.mode === 'room' && f.room !== userRoom);
  const otherRoomMsg = isOtherRoom
    ? `You are registered to ${unit.toLowerCase()} ${userRoom}. You can only report issues for ${unit.toLowerCase()} ${userRoom} or a common area.`
    : '';

  const similar = list.filter(r =>
    r.status < 3 &&
    r.floor === f.floor &&
    r.cat === f.cat &&
    (f.mode === 'room' ? (!r.common && r.room === f.room) : (r.common && r.area === f.area))
  );

  const set = k => e => setF({ ...f, [k]: e.target.value });

  const analyzeWithAI = async () => {
    if (!f.title.trim() && !f.desc.trim()) {
      setAiNote('Enter a title or description first so AI can classify it.');
      return;
    }
    setAiLoading(true);
    try {
      const res = await axios.post(`${API}/ai/analyze`, { title: f.title, desc: f.desc });
      const allowed = getAllowedCats(org);
      const suggestedCat = allowed.includes(res.data.cat) ? res.data.cat : f.cat;
      setF(prev => ({ ...prev, cat: suggestedCat, urgent: !!res.data.urgent }));
      setAiNote(res.data.reason);
    } catch {
      setAiNote('AI service unavailable right now.');
    }
    setAiLoading(false);
  };

  const submit = async e => {
    e.preventDefault();
    const errs = {};
    if (f.title.trim().length < 5) errs.title = 'Enter a title of at least 5 characters.';
    if (f.desc.trim().length < 15) errs.desc = 'Describe the issue in at least 15 characters.';
    if (isOtherRoom) errs.room = otherRoomMsg;
    setErr(errs);
    if (Object.keys(errs).length) return;
    const id = await addReport({
      cat: f.cat, title: f.title.trim(), desc: f.desc.trim(), floor: f.floor, urgent: f.urgent,
      common: f.mode === 'area', room: f.mode === 'room' ? f.room : '', area: f.mode === 'area' ? f.area : ''
    });
    if (id) nav(`/issues/${id}`);
  };

  return (
    <>
      <div className="ph"><div><h1>Report an issue</h1><p className="mut">Tell us where it is and what is wrong.</p></div></div>
      <div className="two f">
        <form onSubmit={submit} noValidate>
          <label>Title<input value={f.title} onChange={set('title')} maxLength={80} placeholder="Short summary of the problem" /><span className="err">{err.title}</span></label>
          <label>Description<textarea rows={4} value={f.desc} onChange={set('desc')} maxLength={500} placeholder="What is wrong, since when, and who it affects" /><span className="err">{err.desc}</span></label>
          <div className="ai-box">
            <span>{aiNote || 'Use Generative AI to auto-detect category & urgency from your description.'}</span>
            <button type="button" className="btn" onClick={analyzeWithAI} disabled={aiLoading}>{aiLoading ? 'Analyzing...' : 'AI Auto-Classify'}</button>
          </div>
          <label>Category
            <select value={f.cat} onChange={set('cat')}>
              {getAllowedCats(org).map(k => <option key={k} value={k}>{Qe[k][0]}</option>)}
            </select>
          </label>
          <label>Floor
            <select value={f.floor} onChange={e => setF({ ...f, floor: +e.target.value, room: roomNum(+e.target.value, 1) })}>
              {Array.from({ length: org.floors }, (_, i) => <option key={i} value={i + 1}>Floor {i + 1}</option>)}
            </select>
          </label>
          <div className="seg">
            <button type="button" aria-pressed={f.mode === 'room'} onClick={() => setF(validUserRoom ? { ...f, mode: 'room', floor: userFl, room: userRoom } : { ...f, mode: 'room' })}>A specific {unit.toLowerCase()}</button>
            <button type="button" aria-pressed={f.mode === 'area'} onClick={() => setF({ ...f, mode: 'area' })}>A common area</button>
          </div>
          {f.mode === 'room' ? (
            <label>{unit} number
              <select value={f.room} onChange={set('room')}>{floorRooms(org, f.floor).map(r => <option key={r}>{r}</option>)}</select>
              {(err.room || otherRoomMsg) && <span className="err">{err.room || otherRoomMsg}</span>}
              {isOtherRoom && validUserRoom && (
                <button type="button" className="lnk" style={{ fontSize: 13, marginTop: 4 }} onClick={() => setF({ ...f, floor: userFl, room: userRoom })}>
                  Switch to my {unit.toLowerCase()} ({userRoom})
                </button>
              )}
            </label>
          ) : (
            <label>Common area<select value={f.area} onChange={set('area')}>{Qa.map(a => <option key={a}>{a}</option>)}</select></label>
          )}
          <label className="chk"><input type="checkbox" checked={f.urgent} onChange={e => setF({ ...f, urgent: e.target.checked })} />Mark as urgent (health or safety is affected)</label>
          {similar.length > 0 && (
            <div className="note" style={{ marginTop: 14, marginBottom: 0 }}>
              <b>Already reported? Upvote instead</b>
              {similar.map(r => (
                <div className="row" key={r.id} style={{ padding: '8px 0 0', border: 0, alignItems: 'center' }}>
                  <div className="rm">
                    <span className="id">{r.id}</span>
                    <Link className="rt" to={`/issues/${r.id}`}>{r.title}</Link>
                  </div>
                  <VoteBtn r={r} />
                </div>
              ))}
            </div>
          )}
          <button className="btn p" style={{ marginTop: 14 }} disabled={isOtherRoom}>Submit report</button>
        </form>
        <aside>
          <h2>What happens next</h2>
          <ol style={{ paddingLeft: 18, margin: '12px 0' }}>
            <li>The report gets an ID you can track in MongoDB.</li>
            <li style={{ marginTop: 8 }}>AI drafts an alert email for the facility administrator (sent when email is configured).</li>
            <li style={{ marginTop: 8 }}>It goes to the <b>{Qe[f.cat][1]}</b> team.</li>
            <li style={{ marginTop: 8 }}>{`Everyone in ${org.name} can see this report and add a "me too".`}</li>
            <li style={{ marginTop: 8 }}>When it is marked fixed, you confirm that it is really resolved.</li>
          </ol>
        </aside>
      </div>
    </>
  );
}

function IssuesPage() {
  const { user, org, list } = useApp();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [st, setSt] = useState('');
  const [who, setWho] = useState('all');
  const [sort, setSort] = useState('votes');
  const [trk, setTrk] = useState('');
  const [trkErr, setTrkErr] = useState('');

  if (!org) return null;
  const filtered = list
    .filter(r => (who === 'all' || r.by === user.email) && (!cat || r.cat === cat) && (st === '' || r.status === +st) && (!q || (r.title + r.area + r.room).toLowerCase().includes(q.toLowerCase())))
    .sort(sort === 'new' ? (a, b) => b.t - a.t : sort === 'old' ? (a, b) => a.t - b.t : (a, b) => b.voters.length - a.voters.length);

  const track = e => {
    e.preventDefault();
    const id = trk.trim().toUpperCase();
    if (list.some(r => r.id === id)) nav(`/issues/${id}`);
    else setTrkErr(`No report found with ID ${id || '(empty)'}`);
  };

  return (
    <>
      <div className="ph">
        <div><h1>Issues</h1><p className="mut">All room and common-area issues in {org.name}.</p></div>
        <form className="trk" onSubmit={track}>
          <input value={trk} onChange={e => { setTrk(e.target.value); setTrkErr(''); }} placeholder="Track by ID, e.g. UX-1001" />
          <button className="btn">Track</button>
        </form>
      </div>
      {trkErr && <p className="err" style={{ marginTop: -12, marginBottom: 12 }}>{trkErr}</p>}
      <div className="flt">
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search title, room or area" />
        <select value={who} onChange={e => setWho(e.target.value)}><option value="all">All visible</option><option value="mine">My reports</option></select>
        <select value={cat} onChange={e => setCat(e.target.value)}><option value="">All categories</option>{getAllowedCats(org).map(k => <option key={k} value={k}>{Qe[k][0]}</option>)}</select>
        <select value={st} onChange={e => setSt(e.target.value)}><option value="">All statuses</option>{jn.map((s, i) => <option key={s} value={i}>{s}</option>)}</select>
        <select value={sort} onChange={e => setSort(e.target.value)}><option value="votes">Most supported</option><option value="new">Newest</option><option value="old">Oldest</option></select>
      </div>
      <p className="sub cnt">{filtered.length} of {list.length} reports</p>
      {filtered.length ? filtered.map(r => <IssueRow key={r.id} r={r} />) : <p className="empty">No reports match these filters.</p>}
    </>
  );
}

function IssueDetailPage() {
  const { id } = useParams();
  const { user, org, staff, list, reportsLoaded, setStatus, confirmFix } = useApp();
  const [st, setSt] = useState(null);
  const [asg, setAsg] = useState('');
  const [note, setNote] = useState('');

  const r = list.find(x => x.id === id);
  if (!org || !reportsLoaded) return <p className="empty">Loading...</p>;
  if (!r) return <p className="empty">Report not found. <Link to="/">Back to overview</Link></p>;

  const mine = r.by === user.email;
  const save = e => {
    e.preventDefault();
    setStatus(r.id, st ?? r.status, note.trim(), asg);
    setSt(null); setNote(''); setAsg('');
  };

  return (
    <>
      <Link className="back" to={staff ? '/manage' : '/issues'}>← {staff ? 'Manage reports' : 'Issues'}</Link>
      <div className="ph">
        <div><span className="id">{r.id}</span><h1>{r.title}{r.urgent && <UrgentBadge />}</h1></div>
        <StatusBadge n={r.status} />
      </div>
      <div className="steps">{jn.map((s, i) => <span key={s} className={i <= r.status ? 'on' : ''}>{s}</span>)}</div>
      {mine && r.status === 3 && (
        <div className="note">
          <b>This report is marked fixed.</b> Is the problem actually resolved?
          <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
            <button className="btn p" onClick={() => confirmFix(r.id, true)}>Yes, it is fixed</button>
            <button className="btn" onClick={() => confirmFix(r.id, false)}>No, still not fixed</button>
          </div>
        </div>
      )}
      <div className="two d">
        <section>
          <h2>Details</h2>
          <dl>
            <dt>Category</dt><dd>{Qe[r.cat][0]}</dd>
            <dt>Team</dt><dd>{Qe[r.cat][1]}</dd>
            <dt>Location</dt><dd>{locText(r, org)}</dd>
            <dt>Assigned to</dt><dd>{r.assignee || 'Not assigned yet'}</dd>
            <dt>Reported by</dt><dd>{r.byName}</dd>
            <dt>Reported on</dt><dd>{fmtDate(r.t)}{isOverdue(r) && <em className="od">Overdue</em>}</dd>
            <dt>Visibility</dt><dd>Everyone in this space</dd>
          </dl>
          <p>{r.desc}</p>
          <VoteBtn r={r} />
          {staff && r.aiEmail?.subject && (
            <div className="ai-box" style={{ flexDirection: 'column', alignItems: 'flex-start', marginTop: 18 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center', gap: 8 }}>
                <b>{r.aiEmail.sent ? `AI Email Sent to Admin (${r.aiEmail.to})` : `AI Email Draft for Admin (${r.aiEmail.to}) — not sent`}</b>
                {r.aiEmail.previewUrl && (
                  <a className="btn" href={r.aiEmail.previewUrl} target="_blank" rel="noreferrer">Open Email Preview</a>
                )}
              </div>
              <div className="sub"><b>Subject:</b> {r.aiEmail.subject}</div>
              <pre style={{ whiteSpace: 'pre-wrap', font: '13px/1.45 inherit', margin: '6px 0 0', background: 'var(--w)', padding: 10, border: '1px solid var(--line)', borderRadius: 3, width: '100%' }}>
                {r.aiEmail.body}
              </pre>
            </div>
          )}
        </section>
        <section>
          <h2>Timeline</h2>
          <ol className="tl">{r.hist.map((h, i) => <li key={i}><b>{jn[h.s]}</b><span>{fmtDate(h.t)}</span>{h.note && <p>{h.note}</p>}</li>)}</ol>
          {staff && r.status < 4 && (
            <form onSubmit={save}>
              <h2>Update report</h2>
              <label style={{ marginTop: 12 }}>Status<select value={st ?? r.status} onChange={e => setSt(+e.target.value)}>{jn.slice(0, 4).map((s, i) => <option key={s} value={i}>{s}</option>)}</select></label>
              <label>Assign to<input value={asg} onChange={e => setAsg(e.target.value)} placeholder={r.assignee || 'For example Suresh (electrician)'} /></label>
              <label>Note (optional)<textarea rows={2} maxLength={160} value={note} onChange={e => setNote(e.target.value)} /></label>
              <button className="btn p">Save update</button>
            </form>
          )}
        </section>
      </div>
    </>
  );
}

function ManagePage() {
  const { org, staff, list, setStatus } = useApp();
  const [q, setQ] = useState('');
  const [fl, setFl] = useState('');
  const [cat, setCat] = useState('');
  const [st, setSt] = useState('');
  if (!staff) return <Navigate to="/" replace />;
  if (!org) return null;

  const filtered = list
    .filter(r => (!fl || r.floor === +fl) && (!cat || r.cat === cat) && (st === '' || r.status === +st) && (!q || (r.title + r.area + r.room).toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => isOverdue(b) - isOverdue(a) || b.urgent - a.urgent || a.t - b.t);

  return (
    <>
      <div className="ph"><div><h1>Manage reports</h1><p className="mut">Overdue and urgent reports come first.</p></div></div>
      <div className="flt">
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search title, room or area" />
        <select value={fl} onChange={e => setFl(e.target.value)}><option value="">All floors</option>{Array.from({ length: org.floors }, (_, i) => <option key={i} value={i + 1}>Floor {i + 1}</option>)}</select>
        <select value={cat} onChange={e => setCat(e.target.value)}><option value="">All categories</option>{getAllowedCats(org).map(k => <option key={k} value={k}>{Qe[k][0]}</option>)}</select>
        <select value={st} onChange={e => setSt(e.target.value)}><option value="">All statuses</option>{jn.map((s, i) => <option key={s} value={i}>{s}</option>)}</select>
      </div>
      <div className="arow h"><span>ID</span><span>Issue</span><span>Location</span><span>Team</span><span>Age</span><span>Status</span></div>
      {filtered.length ? filtered.map(r => (
        <div className="arow" key={r.id}>
          <span className="id">{r.id}</span>
          <div><Link className="rt" to={`/issues/${r.id}`}>{r.title}</Link>{r.urgent && <UrgentBadge />}<div className="sub">{Qe[r.cat][0]}{r.assignee && ` · ${r.assignee}`}</div></div>
          <span>{locText(r, org)}</span>
          <span>{Qe[r.cat][1]}</span>
          <span>{timeAgo(r.t)}{isOverdue(r) && <em className="od">Overdue</em>}</span>
          <select value={r.status} disabled={r.status === 4} onChange={e => setStatus(r.id, +e.target.value)}>{jn.slice(0, r.status === 4 ? 5 : 4).map((s, i) => <option key={s} value={i}>{s}</option>)}</select>
        </div>
      )) : <p className="empty">No reports in this view.</p>}
    </>
  );
}

function FloorPage() {
  const { org, staff, list, setOcc } = useApp();
  const [fl, setFl] = useState(1);
  const [sel, setSel] = useState(null);
  const [qr, setQr] = useState({ url: '', src: '' });

  const qrUrl = (org && sel) ? `${window.location.origin}/report?org=${encodeURIComponent(org.id)}&floor=${fl}&room=${encodeURIComponent(sel)}` : '';
  useEffect(() => {
    if (!staff || !qrUrl) return;
    let active = true;
    QRCode.toDataURL(qrUrl, { width: 240, margin: 1 })
      .then(src => { if (active) setQr({ url: qrUrl, src }); })
      .catch(console.error);
    return () => { active = false; };
  }, [staff, qrUrl]);

  if (!staff) return <Navigate to="/" replace />;
  if (!org) return null;

  const qrImg = qr.url === qrUrl ? qr.src : '';

  const unit = qe[org.type].unit;
  const open = list.filter(r => r.status < 3);
  const rooms = floorRooms(org, fl);
  const getOcc = rm => (org.occ && org.occ[rm]) || 'occupied';
  const countOcc = st => rooms.filter(rm => getOcc(rm) === st).length;
  const commonOpen = open.filter(r => r.floor === fl && r.common);
  const roomReports = sel ? list.filter(r => r.room === sel).sort((a, b) => b.t - a.t) : [];

  return (
    <>
      <div className="ph"><div><h1>Floor view</h1><p className="mut">See which rooms have open issues, and manage occupancy for each room.</p></div></div>
      <div className="tabs fx" role="tablist">
        {Array.from({ length: org.floors }, (_, i) => i + 1).map(n => (
          <button key={n} role="tab" aria-selected={n === fl} onClick={() => { setFl(n); setSel(null); }}>Floor {n} ({open.filter(r => r.floor === n).length})</button>
        ))}
      </div>
      <div className="fh">
        <p className="sub">{countOcc('occupied')} occupied · {countOcc('vacant')} vacant · {countOcc('maint')} under maintenance</p>
        <div className="lg2"><span>Amber edge: open issue</span><span>Red edge: urgent or overdue</span><span>Dashed: vacant</span></div>
      </div>
      <div className="fl">
        {rooms.map(rm => {
          const rOpen = open.filter(r => r.room === rm);
          const hasUrg = rOpen.some(r => r.urgent || isOverdue(r));
          const oc = getOcc(rm);
          return (
            <button key={rm} className={`cell${oc === 'vacant' ? ' v' : oc === 'maint' ? ' m' : ''}${hasUrg ? ' u' : rOpen.length ? ' o' : ''}${sel === rm ? ' sel' : ''}`} onClick={() => setSel(rm)}>
              <b>{rm}</b><span>{Po[oc]}</span><br /><span>{rOpen.length ? `${rOpen.length} open` : 'No issues'}</span>
            </button>
          );
        })}
      </div>
      {sel ? (
        <section>
          <h2>{unit} {sel}</h2>
          <label style={{ marginTop: 12, maxWidth: 260 }}>Occupancy<select value={getOcc(sel)} onChange={e => setOcc(sel, e.target.value)}>{Object.entries(Po).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <div className="qr-box qr-print">
            {qrImg && <img className="qr-img" src={qrImg} alt={`QR code for ${unit} ${sel}`} width={120} height={120} />}
            <div className="qr-label">{unit} {sel}</div>
            <div className="no-print">
              <div className="sub">Scan to report an issue for {unit} {sel}</div>
              <button type="button" className="btn" style={{ marginTop: 8 }} onClick={() => window.print()} disabled={!qrImg}>Print</button>
            </div>
          </div>
          {roomReports.length ? roomReports.map(r => <IssueRow key={r.id} r={r} />) : <p className="empty">No reports for this {unit.toLowerCase()}.</p>}
        </section>
      ) : (
        <section>
          <h2>Common areas on floor {fl}</h2>
          {commonOpen.length ? commonOpen.map(r => <IssueRow key={r.id} r={r} />) : <p className="empty">No open common-area issues. Select a {unit.toLowerCase()} above to see its reports.</p>}
        </section>
      )}
    </>
  );
}

function Layout({ children }) {
  const { user, org, staff, logout, toast } = useApp();
  const location = useLocation();
  if (!user) return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />;
  return (
    <>
      <header className="top">
        <div className="brand"><Logo />Urbix</div>
        <nav id="nav">
          <NavLink to="/" end>Overview</NavLink>
          {!staff && <NavLink to="/report">Report an issue</NavLink>}
          {!staff && <NavLink to="/issues">Issues</NavLink>}
          {staff && <NavLink to="/manage">Manage reports</NavLink>}
          {staff && <NavLink to="/floors">Floor view</NavLink>}
        </nav>
        <div className="usr">
          <span>{user.name}</span>
          <span className="tag">{staff ? 'Facility staff' : 'Occupant'}</span>
          {org && <span className="sub">{org.name} · {qe[org.type].label}</span>}
          <button className="btn" onClick={logout}>Sign out</button>
        </div>
      </header>
      <main>{children}</main>
      <footer>Urbix Full-Stack MERN Application · Connected to MongoDB Atlas &amp; Generative AI.</footer>
      <div id="toast" className={toast ? 'show' : ''} role="status" aria-live="polite">{toast}</div>
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <Routes>
          <Route path="/login" element={<AuthPage />} />
          <Route path="/" element={<Layout><OverviewPage /></Layout>} />
          <Route path="/issues" element={<Layout><IssuesPage /></Layout>} />
          <Route path="/issues/:id" element={<Layout><IssueDetailPage /></Layout>} />
          <Route path="/report" element={<Layout><ReportPage /></Layout>} />
          <Route path="/manage" element={<Layout><ManagePage /></Layout>} />
          <Route path="/floors" element={<Layout><FloorPage /></Layout>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppProvider>
    </BrowserRouter>
  );
}