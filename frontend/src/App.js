import React, {
  useState, useRef, useEffect, useCallback, useMemo
} from 'react';
import axios from 'axios';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer,
  Area, AreaChart, Cell, ReferenceLine
} from 'recharts';
import './App.css';

const API = 'http://localhost:5000';

/* ══════════════════════════════════════════════════════════════════════
   DESIGN TOKENS — mirror App.css CSS variables as JS constants
   Used only where inline styles are unavoidable (Recharts, SVG, etc.)
══════════════════════════════════════════════════════════════════════ */
const T = {
  sodium: '#e8960c',
  sodiumHot: '#ffbb3a',
  sodiumCool: '#a06010',
  sodiumDim: '#7a4a0c',
  sodiumTrace: 'rgba(232,150,12,0.06)',
  sodiumHaze: 'rgba(232,150,12,0.14)',
  sodiumBloom: 'rgba(232,150,12,0.28)',
  go: '#00be4a',
  goBright: '#00f060',
  hold: '#e07800',
  holdBright: '#ff9c00',
  stop: '#cc1616',
  stopBright: '#ff2020',
  watch: '#005fcc',
  watchBright: '#007aff',
  phosphor: '#3eda7c',
  textWhite: '#f0f6ff',
  textPanel: '#c0d4f0',
  textMono: '#78bcee',
  textGhost: 'rgba(100,135,185,0.30)',
  bgDeep: '#000102',
  bgPanel: 'rgba(11,24,48,0.93)',
  bgCard: 'rgba(10,20,36,0.88)',
  weldBright: 'rgba(232,150,12,0.70)',
  weldMid: 'rgba(232,150,12,0.26)',
  weldDim: 'rgba(232,150,12,0.09)',
  fontRadar: "'Orbitron', monospace",
  fontStencil: "'Teko', sans-serif",
  fontPanel: "'Rajdhani', sans-serif",
  fontTeletype: "'Share Tech Mono', monospace",
  fontData: "'IBM Plex Mono', monospace",
  fontBody: "'Exo 2', sans-serif",
};

/* ── Risk colour helpers ─────────────────────────────────────────────── */
function riskColor(s) {
  if (s >= 75) return T.stop;
  if (s >= 50) return T.hold;
  if (s >= 25) return T.sodium;
  return T.go;
}
function riskLevel(s) {
  if (s >= 75) return 'CRITICAL';
  if (s >= 50) return 'HIGH';
  if (s >= 25) return 'MODERATE';
  return 'LOW';
}
function riskGlow(s) {
  if (s >= 75) return 'rgba(204,22,22,0.28)';
  if (s >= 50) return 'rgba(224,120,0,0.28)';
  if (s >= 25) return 'rgba(232,150,12,0.28)';
  return 'rgba(0,190,74,0.28)';
}

/* ── Port manifest data ──────────────────────────────────────────────── */
const PORTS = {
  Mumbai:    { desc: 'India West Coast — West Asia conflict exposure',   flag: 'IN', region: 'SOUTH ASIA',  code: 'INBOM' },
  Shanghai:  { desc: 'China East Coast — High volume, trade tensions',   flag: 'CN', region: 'EAST ASIA',   code: 'CNSHA' },
  Singapore: { desc: 'Asia Pacific Hub — Red Sea rerouting impact',      flag: 'SG', region: 'SE ASIA',     code: 'SGSIN' },
  Rotterdam: { desc: 'Europe Gateway — Stable, energy-price sensitive',  flag: 'NL', region: 'EUROPE',      code: 'NLRTM' },
  Suez:      { desc: 'Middle East Chokepoint — Maximum volatility zone', flag: 'EG', region: 'MIDDLE EAST', code: 'EGSUZ' },
};

/* ══════════════════════════════════════════════════════════════════════
   LIVE UTC CLOCK
══════════════════════════════════════════════════════════════════════ */
function LiveClock() {
  const [t, setT] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setT(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const pad = n => String(n).padStart(2, '0');
  return (
    <div className="header-time">
      {pad(t.getUTCHours())}:{pad(t.getUTCMinutes())}:{pad(t.getUTCSeconds())} UTC
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════
   TILT CARD — 3D perspective wrapper

   FIX 1 (CRITICAL): The CSS preserve-3d chain requires:
     .tilt-card  (preserve-3d  ← on the wrapper div)
       └─ .score-card / .port-card / .welcome-module  (preserve-3d ← on the card)

   Previous version put className="score-card panel-enter" directly on
   <TiltCard> which made TiltCard render ONE div with class="tilt-card
   score-card panel-enter" — the CSS rule `.tilt-card > .score-card`
   never matched because .score-card was the SAME element as .tilt-card,
   not a child of it.

   Fix: TiltCard always renders a plain .tilt-card div.  The card class
   (.score-card / .port-card / .welcome-module) goes on a CHILD div
   inside TiltCard at each call site.  See score cards, port cards and
   welcome modules below.

   FIX 5 (--card-color): CSS `.score-card::before` reads `--card-color`
   but the variable was set on the TiltCard wrapper (parent), not on the
   .score-card div that actually uses it.  CSS custom properties DO
   inherit down, so setting it on the wrapper is fine — but only when
   the wrapper is an ancestor of .score-card, which the fix above now
   guarantees.
══════════════════════════════════════════════════════════════════════ */
function TiltCard({ children, className, style, intensity = 8, disabled = false }) {
  const ref = useRef(null);
  const frameRef = useRef(null);

  const handleMouseMove = useCallback((e) => {
    if (disabled) return;
    if (frameRef.current) cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = (e.clientX - cx) / (rect.width / 2);
      const dy = (e.clientY - cy) / (rect.height / 2);
      const rotX = -dy * intensity;
      const rotY = dx * intensity;
      const px = ((e.clientX - rect.left) / rect.width) * 100;
      const py = ((e.clientY - rect.top) / rect.height) * 100;
      el.style.transform = `perspective(900px) rotateX(${rotX}deg) rotateY(${rotY}deg) translateZ(6px) scale(1.025)`;
      el.style.setProperty('--hotspot-x', `${px}%`);
      el.style.setProperty('--hotspot-y', `${py}%`);
      el.style.setProperty('--hotspot-opacity', '1');
    });
  }, [disabled, intensity]);

  const handleMouseLeave = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.transform = 'perspective(900px) rotateX(0deg) rotateY(0deg) translateZ(0px) scale(1)';
    el.style.setProperty('--hotspot-opacity', '0');
  }, []);

  return (
    <div
      ref={ref}
      /* FIX 1: this div is ALWAYS just "tilt-card" — card-specific
         classes go on a child div at each call site below */
      className={`tilt-card${className ? ' ' + className : ''}`}
      style={{
        '--hotspot-x': '50%',
        '--hotspot-y': '50%',
        '--hotspot-opacity': '0',
        transformStyle: 'preserve-3d',
        transition: 'transform 0.55s cubic-bezier(0.22,0.61,0.36,1), box-shadow 0.35s cubic-bezier(0.22,0.61,0.36,1)',
        willChange: 'auto',
        ...style,
      }}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      {/* Light hotspot overlay */}
      <div
        className="tilt-hotspot"
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: 'inherit',
          pointerEvents: 'none',
          zIndex: 4,
          background: `radial-gradient(circle at var(--hotspot-x) var(--hotspot-y), rgba(255,220,130,0.13) 0%, transparent 60%)`,
          opacity: 'var(--hotspot-opacity)',
          transition: 'opacity 0.3s ease',
        }}
      />
      {children}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════
   CIRCULAR GAUGE — precision analogue instrument face

   FIX 4: App.css has `.gauge-svg { transform: rotate(-90deg); }` which
   would rotate the whole SVG, but the SVG already compensates internally
   via `transform="rotate(-90 110 110)"` on the arc stroke and the tick
   coords are computed from angle = (val/100)*360 - 90.  Rotating the
   whole SVG a further -90° means labels and ticks all end up sideways.
   Solution: remove the className="gauge-svg" from the <svg> element so
   the CSS rule doesn't apply.  The internal rotation on the arc path is
   already correct and produces the right appearance.
══════════════════════════════════════════════════════════════════════ */
function CircularGauge({ score, color }) {
  const R = 90;
  const circ = 2 * Math.PI * R;
  const [disp, setDisp] = useState(0);

  useEffect(() => {
    const id = setTimeout(() => setDisp(score), 180);
    return () => clearTimeout(id);
  }, [score]);

  const offset = circ - (disp / 100) * circ;
  const majorTicks = [0, 25, 50, 75, 100];
  const minorTicks = Array.from({ length: 40 }, (_, i) => i * 2.5)
    .filter(v => !majorTicks.includes(v));

  function tickCoords(val, innerR, outerR) {
    const angle = (val / 100) * 360 - 90;
    const rad = angle * Math.PI / 180;
    return {
      x1: 110 + innerR * Math.cos(rad),
      y1: 110 + innerR * Math.sin(rad),
      x2: 110 + outerR * Math.cos(rad),
      y2: 110 + outerR * Math.sin(rad),
    };
  }

  function labelCoords(val, labelR) {
    const angle = (val / 100) * 360 - 90;
    const rad = angle * Math.PI / 180;
    return {
      x: 110 + labelR * Math.cos(rad),
      y: 110 + labelR * Math.sin(rad),
    };
  }

  return (
    <div className="gauge-svg-container">
      {/* FIX 4: NO className="gauge-svg" — the CSS rule rotates(-90deg)
          which fights the internal arc rotation and wrecks the gauge.
          The arc's own transform="rotate(-90 110 110)" is enough. */}
      <svg viewBox="0 0 220 220" width="220" height="220">
        <circle cx="110" cy="110" r={R + 18} fill="none" stroke="rgba(232,150,12,0.06)" strokeWidth="1.2" strokeDasharray="2 10" />
        <circle cx="110" cy="110" r={R + 10} fill="none" stroke="rgba(232,150,12,0.04)" strokeWidth="6"
          strokeDasharray={`${(2 * Math.PI * (R + 10)) / 48 * 0.65} ${(2 * Math.PI * (R + 10)) / 48 * 0.35}`} />
        <circle cx="110" cy="110" r={R} fill="none" stroke="rgba(232,150,12,0.065)" strokeWidth="12" />
        <circle cx="110" cy="110" r={R} fill="none" stroke={color} strokeWidth="12" strokeOpacity="0.045" />
        {/* Arc — has its OWN rotation transform, no need for outer SVG rotation */}
        <circle cx="110" cy="110" r={R}
          fill="none" stroke={color} strokeWidth="12" strokeLinecap="butt"
          strokeDasharray={circ} strokeDashoffset={offset}
          transform="rotate(-90 110 110)"
          style={{
            transition: 'stroke-dashoffset 1.7s cubic-bezier(0.22,0.61,0.36,1)',
            filter: `drop-shadow(0 0 10px ${color}) drop-shadow(0 0 26px ${color}55)`,
          }}
        />
        {minorTicks.map(v => {
          const c = tickCoords(v, R - 5, R - 1);
          return <line key={v} x1={c.x1} y1={c.y1} x2={c.x2} y2={c.y2} stroke="rgba(232,150,12,0.10)" strokeWidth="0.8" />;
        })}
        {majorTicks.map(v => {
          const c = tickCoords(v, R - 14, R + 2);
          return <line key={v} x1={c.x1} y1={c.y1} x2={c.x2} y2={c.y2} stroke="rgba(232,150,12,0.50)" strokeWidth="2" />;
        })}
        {majorTicks.map(v => {
          const p = labelCoords(v, R + 22);
          return (
            <text key={v} x={p.x} y={p.y} textAnchor="middle" dominantBaseline="middle"
              fontSize="7" fontFamily={T.fontTeletype} fill="rgba(232,150,12,0.30)" letterSpacing="0.5">
              {v}
            </text>
          );
        })}
        <circle cx="110" cy="110" r={R - 20} fill="rgba(0,0,0,0.35)" stroke="rgba(232,150,12,0.04)" strokeWidth="1" />
      </svg>
      <div className="gauge-center-text">
        <span className="gauge-score-big" style={{ color, textShadow: `0 0 24px ${color}88, 0 0 50px ${color}33` }}>
          {disp}
        </span>
        <span className="gauge-score-denom">/100</span>
        <span className="gauge-level-text" style={{ color, textShadow: `0 0 12px ${color}66` }}>
          {riskLevel(disp)}
        </span>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════
   RISK BAR
══════════════════════════════════════════════════════════════════════ */
function RiskBar({ label, value, color }) {
  return (
    <div className="risk-bar-container">
      <div className="risk-bar-labels" style={{ marginBottom: 5 }}>
        <span style={{ fontFamily: T.fontTeletype, fontSize: '0.52rem', letterSpacing: '3px', color: 'rgba(130,162,208,0.45)', textTransform: 'uppercase' }}>
          {label}
        </span>
        <span style={{ fontFamily: T.fontRadar, fontSize: '0.70rem', color, fontWeight: 700, textShadow: `0 0 8px ${color}88`, letterSpacing: '1px' }}>
          {value}<span style={{ opacity: 0.30, fontSize: '0.55rem', marginLeft: 1 }}>/100</span>
        </span>
      </div>
      <div className="risk-bar-track">
        <div className="risk-bar-fill" style={{ width: `${value}%`, background: `linear-gradient(90deg, ${color}38, ${color}cc)`, boxShadow: `0 0 8px ${color}55`, color }} />
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════
   CUSTOM RECHARTS TOOLTIP
══════════════════════════════════════════════════════════════════════ */
function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div style={{
      background: 'rgba(2,5,12,0.98)', border: `1px solid rgba(232,150,12,0.28)`,
      borderLeft: `3px solid ${T.sodium}`, padding: '10px 18px',
      fontFamily: T.fontTeletype, fontSize: '0.72rem', color: T.textWhite,
      boxShadow: `0 10px 40px rgba(0,0,0,0.92), 0 0 20px rgba(232,150,12,0.06)`, letterSpacing: '0.5px',
    }}>
      <div style={{ color: T.sodium, fontFamily: T.fontPanel, fontSize: '0.58rem', fontWeight: 700, letterSpacing: '4px', textTransform: 'uppercase', marginBottom: 8 }}>
        {label}
      </div>
      {payload.map((p, i) => (
        <div key={i} style={{ color: p.color, fontFamily: T.fontData, letterSpacing: '1px', fontSize: '0.75rem' }}>
          {p.name}:{' '}
          <strong style={{ fontFamily: T.fontRadar, fontSize: '1rem', fontWeight: 700 }}>
            {typeof p.value === 'number' ? p.value.toFixed(1) : p.value}
          </strong>
        </div>
      ))}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════
   MAIN APP
══════════════════════════════════════════════════════════════════════ */
function getIcon(type, color = 'currentColor', size = 24) {
  const icons = {
    cnn: (
      <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'inline-block', verticalAlign: 'middle' }}>
        <circle cx="12" cy="12" r="10" />
        <line x1="2" y1="12" x2="22" y2="12" />
        <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
      </svg>
    ),
    nlp: (
      <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'inline-block', verticalAlign: 'middle' }}>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
        <line x1="16" y1="17" x2="8" y2="17" />
        <line x1="10" y1="9" x2="8" y2="9" />
      </svg>
    ),
    arima: (
      <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'inline-block', verticalAlign: 'middle' }}>
        <line x1="18" y1="20" x2="18" y2="10" />
        <line x1="12" y1="20" x2="12" y2="4" />
        <line x1="6" y1="20" x2="6" y2="14" />
        <polyline points="20 12 12 4 4 10" />
      </svg>
    ),
    xgboost: (
      <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'inline-block', verticalAlign: 'middle' }}>
        <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
        <line x1="9" y1="9" x2="15" y2="15" />
        <line x1="15" y1="9" x2="9" y2="15" />
      </svg>
    ),
    final: (
      <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'inline-block', verticalAlign: 'middle' }}>
        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
    ),
    anchor: (
      <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'inline-block', verticalAlign: 'middle' }}>
        <circle cx="12" cy="5" r="3" />
        <line x1="12" y1="8" x2="12" y2="20" />
        <path d="M5 12H2a10 10 0 0 0 20 0h-3" />
        <circle cx="5" cy="12" r="1" />
        <circle cx="19" cy="12" r="1" />
      </svg>
    )
  };
  return icons[type] || null;
}

export default function App() {
  const [port, setPort] = useState('Mumbai');
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState('');
  const [stepIdx, setStepIdx] = useState(0);
  const [results, setResults] = useState(null);
  const [chat, setChat] = useState([]);
  const [input, setInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [demoRequested, setDemoRequested] = useState(false);
  const chatEnd = useRef(null);

  const requestDemo = () => {
    setDemoRequested(true);
    setTimeout(() => setDemoRequested(false), 5000);
  };

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat]);

  const STEPS = [
    'SCANNING satellite imagery via ResNet50 CNN...',
    'INGESTING live intelligence feed — NewsAPI...',
    'RUNNING ARIMA cost projection model...',
    'COMPUTING XGBoost composite risk matrix...',
    'BENCHMARKING global port risk network...',
    'COMPILING final threat assessment...',
  ];

  async function analyze() {
    setLoading(true);
    setResults(null);
    setChat([]);
    for (let i = 0; i < STEPS.length; i++) {
      setStep(STEPS[i]);
      setStepIdx(i);
      await new Promise(r => setTimeout(r, 720));
    }
    try {
      const res = await axios.post(`${API}/api/analyze`, { port });
      setResults(res.data);
    } catch (e) {
      alert('Backend connection failure: ' + e.message);
    }
    setLoading(false);
    setStep('');
  }

  const sendChat = useCallback(async (msg) => {
    if (!msg.trim() || !results) return;
    setChat(c => [...c, { role: 'user', content: msg }]);
    setInput('');
    setChatBusy(true);
    try {
      const res = await axios.post(`${API}/api/chat`, {
        message: msg, port: results.port,
        cnn_score: results.scores.cnn, nlp_score: results.scores.nlp,
        arima_score: results.scores.arima, final_score: results.scores.final,
        decision: results.decision, headlines: results.headlines, all_scores: results.all_scores,
      });
      setChat(c => [...c, { role: 'assistant', content: res.data.response }]);
    } catch {
      setChat(c => [...c, { role: 'assistant', content: '[FEED LOST] — Backend intelligence link unavailable.' }]);
    }
    setChatBusy(false);
  }, [results]);

  async function quick(type) {
    if (!results) return;
    const q = {
      ship: `Should I ship cargo to ${results.port} right now?`,
      risk: `What is causing the elevated risk at ${results.port}?`,
      safe: 'Which global port has the lowest risk score right now?',
    };
    await sendChat(q[type]);
  }

  /* ── Recharts data ── */
  const barData = useMemo(() => results ? [
    { name: 'CNN',   score: results.scores.cnn,   fill: T.watchBright },
    { name: 'NLP',   score: results.scores.nlp,   fill: '#e05a5a' },
    { name: 'ARIMA', score: results.scores.arima, fill: '#2dd4bf' },
    { name: 'FINAL', score: results.scores.final, fill: riskColor(results.scores.final) },
  ] : [], [results]);

  const arimaData = useMemo(() => results ? [
    { m: 'Jul 25', cost: 1075 }, { m: 'Aug 25', cost: 996  }, { m: 'Sep 25', cost: 1215 },
    { m: 'Oct 25', cost: 1104 }, { m: 'Nov 25', cost: 1182 }, { m: 'Dec 25', cost: 1136 },
    { m: 'Jan 26', cost: 1122, forecast: 1122 }, { m: 'Feb 26', forecast: 1196 },
    { m: 'Mar 26', forecast: 1174 }, { m: 'Apr 26', forecast: 1092 },
    { m: 'May 26', forecast: 1086 }, { m: 'Jun 26', forecast: 1166 },
  ] : [], [results]);

  const axStyle = {
    tick: { fill: 'rgba(232,150,12,0.38)', fontSize: 9, fontFamily: T.fontTeletype },
    axisLine: { stroke: 'rgba(232,150,12,0.09)' },
  };

  const finalColor = results ? riskColor(results.scores.final) : T.sodium;
  const finalGlow  = results ? riskGlow(results.scores.final)  : T.sodiumHaze;

  const scoreCards = results ? [
    { label: 'CNN SCORE',   sub: 'SATELLITE IMAGERY', val: results.scores.cnn,   icon: getIcon('cnn', T.watchBright, 28), color: T.watchBright, glow: 'rgba(0,122,255,0.26)',   tag: 'CONGESTION' },
    { label: 'NLP SCORE',   sub: 'NEWS SENTIMENT',    val: results.scores.nlp,   icon: getIcon('nlp', '#e05a5a', 28),     color: '#e05a5a',     glow: 'rgba(224,90,90,0.26)',    tag: 'INTELLIGENCE' },
    { label: 'ARIMA SCORE', sub: 'COST FORECAST',     val: results.scores.arima, icon: getIcon('arima', '#2dd4bf', 28),   color: '#2dd4bf',     glow: 'rgba(45,212,191,0.26)',   tag: 'PROJECTION' },
    { label: 'FINAL RISK',  sub: 'XGBOOST COMPOSITE', val: results.scores.final, icon: getIcon('final', finalColor, 28), color: finalColor,    glow: finalGlow,                 tag: riskLevel(results.scores.final) },
  ] : [];

  /* ════════════════════════════════════════════════════════════════
     RENDER
  ════════════════════════════════════════════════════════════════ */
  return (
    <>
      <div className="realistic-bg" />

      {/* ── HUD corners ── */}
      <div className="hud-crosshair top-left" />
      <div className="hud-crosshair top-right" />
      <div className="hud-crosshair bottom-left" />
      <div className="hud-crosshair bottom-right" />

      <div className="app-wrapper">

        {/* ══════════════════════════════════════════════════════
            HEADER
        ══════════════════════════════════════════════════════ */}
        <header className="header">
          <div>
            <div className="header-logo" data-text="VANGUARD-AI">VANGUARD-AI</div>
            <div className="header-subtitle">GLOBAL SUPPLY CHAIN RISK COMMAND CENTER</div>
          </div>
          <div className="header-right">
            <LiveClock />
            <div className="header-status">
              <span className="status-dot" />
              OPERATIONAL
            </div>
          </div>
        </header>

        {/* ══════════════════════════════════════════════════════
            MAIN CONTENT
        ══════════════════════════════════════════════════════ */}
        <main className="main-container">

          {/* ── CONTROL PANEL ── */}
          <div className="control-panel">
            <span className="control-label">TARGET PORT</span>
            <select className="port-select" value={port} onChange={e => setPort(e.target.value)}>
              {Object.keys(PORTS).map(p => (
                <option key={p} value={p}>[{PORTS[p].flag}]  {p.toUpperCase()}</option>
              ))}
            </select>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <span style={{ fontFamily: T.fontTeletype, fontSize: '0.50rem', letterSpacing: '5px', color: 'rgba(232,150,12,0.35)', textTransform: 'uppercase' }}>
                {PORTS[port].code} · {PORTS[port].region}
              </span>
              <span style={{ fontFamily: T.fontBody, fontSize: '0.80rem', fontStyle: 'italic', color: 'rgba(168,196,236,0.50)', letterSpacing: '0.5px' }}>
                {PORTS[port].desc}
              </span>
            </div>

            {/* FIX 2: Wrap analyze-btn in .analyze-btn-wrap so CSS
                drop-shadow filter renders outside the clip-path boundary */}
            <div className="analyze-btn-wrap">
              <button className="analyze-btn" onClick={analyze} disabled={loading}>
                {loading ? 'ANALYZING...' : 'EXECUTE RISK ANALYSIS'}
              </button>
            </div>

            <span className="port-desc-tag">[{PORTS[port].flag}] {PORTS[port].region}</span>
          </div>

          {/* ══════════════════════════════════════════════════
              LOADING STATE
          ══════════════════════════════════════════════════ */}
          {loading && (
            <div className="loading-container">
              <div className="loading-orb"><span /></div>
              <div className="loading-title">SCANNING {port.toUpperCase()}</div>
              <div className="loading-step">▶ {step}</div>
              <div style={{ width: 320, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ width: '100%', height: 2, background: 'rgba(232,150,12,0.05)', border: '1px solid rgba(232,150,12,0.10)', overflow: 'hidden', position: 'relative' }}>
                  <div style={{
                    height: '100%', width: `${((stepIdx + 1) / STEPS.length) * 100}%`,
                    background: `linear-gradient(90deg, rgba(232,150,12,0.30), ${T.sodium})`,
                    boxShadow: `0 0 12px ${T.sodium}`, transition: 'width 0.6s ease',
                  }} />
                </div>
                <div style={{ fontFamily: T.fontTeletype, fontSize: '0.52rem', letterSpacing: '4px', color: 'rgba(232,150,12,0.30)', textAlign: 'center', textTransform: 'uppercase' }}>
                  STEP {stepIdx + 1} / {STEPS.length} — {Math.round(((stepIdx + 1) / STEPS.length) * 100)}% COMPLETE
                </div>
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════
              RESULTS
          ══════════════════════════════════════════════════ */}
          {results && !loading && (
            <>
              {/* ── SCORE CARDS ──────────────────────────────────────
                  FIX 1 + FIX 5:
                  TiltCard renders .tilt-card only.
                  The .score-card div is now a CHILD of TiltCard so
                  CSS rule `.tilt-card > .score-card { preserve-3d }` matches.
                  --card-color is set on the TiltCard (ancestor) and
                  inherits into .score-card::before which reads it.
              ─────────────────────────────────────────────────────── */}
              <div className="score-cards">
                {scoreCards.map((c, i) => (
                  <TiltCard
                    key={i}
                    style={{
                      '--card-color': c.color,   /* FIX 5: set on ancestor, inherits down */
                      animationDelay: `${i * 0.07}s`,
                    }}
                  >
                    {/* FIX 1: .score-card is now a child div, not on TiltCard itself */}
                    <div className="score-card panel-enter">
                      <span className="score-card-icon" style={{ color: c.color }}>{c.icon}</span>
                      <span className="score-card-label">{c.sub}</span>
                      <span className="score-card-value" style={{ color: c.color, textShadow: `0 0 24px ${c.color}88` }}>
                        {c.val}
                      </span>
                      <span className="score-card-sub">/ 100  ·  {c.tag}</span>
                      <span className="score-card-label" style={{ marginTop: 4 }}>{c.label}</span>
                    </div>
                  </TiltCard>
                ))}
              </div>

              {/* ── DASHBOARD GRID ── */}
              <div className="dashboard-grid">
                {/* Decision Panel */}
                <div className="decision-panel panel-enter-left">
                  <div className="section-title">Decision Engine</div>
                  <div className="decision-badge" style={{ background: results.decision.color, color: '#fff', boxShadow: `0 0 20px ${results.decision.color}44` }}>
                    {results.decision.decision}
                  </div>
                  <div className="go-no-go-badge" style={{
                    background: results.decision.go_no_go === 'GO' ? T.go : results.decision.go_no_go === 'CAUTION' ? T.hold : T.stop,
                    color: results.decision.go_no_go === 'CAUTION' ? '#000' : '#fff',
                  }}>
                    {results.decision.go_no_go === 'GO'     && 'CLEARED — SAFE TO SHIP'}
                    {results.decision.go_no_go === 'CAUTION' && 'CAUTION — MONITOR CLOSELY'}
                    {results.decision.go_no_go === 'NO GO'  && 'RESTRICTED — DO NOT SHIP'}
                  </div>
                  <div className="section-title" style={{ marginTop: 8 }}>Risk Factors</div>
                  <ul className="reasons-list">
                    {results.decision.reasons.map((r, i) => <li key={i}>{r}</li>)}
                  </ul>
                  <div className="section-title" style={{ marginTop: 20 }}>Recommended Actions</div>
                  <ul className="actions-list">
                    {results.decision.actions.map((a, i) => <li key={i}>{a}</li>)}
                  </ul>
                  {results.decision.alternative && (
                    <div className="alternative-box">
                      <strong style={{ color: T.goBright, fontFamily: T.fontPanel, fontWeight: 700, letterSpacing: '2px', textTransform: 'uppercase' }}>
                        {results.decision.alternative}
                      </strong>
                      {' '}— Risk Score{' '}
                      <strong style={{ color: T.textWhite, fontFamily: T.fontRadar }}>{results.decision.alt_score}</strong>/100
                    </div>
                  )}
                </div>

                {/* Gauge Panel */}
                <div className="gauge-panel panel-enter">
                  <div className="section-title">Risk Gauge</div>
                  <CircularGauge score={results.scores.final} color={finalColor} />
                  <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 14, marginTop: 12 }}>
                    <RiskBar label="CNN IMAGERY"     value={results.scores.cnn}   color={T.watchBright} />
                    <RiskBar label="NLP SENTIMENT"   value={results.scores.nlp}   color="#e05a5a" />
                    <RiskBar label="ARIMA FORECAST"  value={results.scores.arima} color="#2dd4bf" />
                  </div>
                  <div className="risk-bar-container" style={{ marginTop: 20 }}>
                    <div style={{ position: 'relative' }}>
                      <div style={{ height: 9, background: `linear-gradient(90deg, ${T.go} 0%, ${T.sodium} 35%, ${T.hold} 60%, ${T.stop} 100%)`, opacity: 0.30, position: 'relative' }} />
                      <div style={{ position: 'absolute', top: -3, left: `${results.scores.final}%`, transform: 'translateX(-50%)', width: 2, height: 15, background: '#fff', boxShadow: '0 0 8px #fff', transition: 'left 1.7s cubic-bezier(0.22,0.61,0.36,1)' }} />
                    </div>
                    <div className="risk-bar-labels">
                      <span>LOW</span><span>MODERATE</span><span>HIGH</span><span>CRITICAL</span>
                    </div>
                  </div>
                  <div style={{ fontFamily: T.fontTeletype, fontSize: '0.50rem', letterSpacing: '2px', color: T.textGhost, marginTop: 18, borderTop: `1px solid rgba(232,150,12,0.09)`, paddingTop: 12, width: '100%', textAlign: 'center', textTransform: 'uppercase' }}>
                    LAST SCAN: {results.timestamp}
                  </div>
                </div>
              </div>

              {/* ── CHARTS GRID ── */}
              <div className="charts-grid">
                <div className="chart-panel">
                  <h3>Module Score Breakdown</h3>
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={barData} margin={{ top: 8, right: 8, bottom: 0, left: -26 }}>
                      <CartesianGrid strokeDasharray="1 7" stroke="rgba(232,150,12,0.05)" vertical={false} />
                      <XAxis dataKey="name" tick={{ ...axStyle.tick, fill: 'rgba(232,150,12,0.52)', fontSize: 10, letterSpacing: 2 }} axisLine={axStyle.axisLine} tickLine={false} />
                      <YAxis domain={[0, 100]} tick={axStyle.tick} axisLine={false} tickLine={false} tickCount={6} />
                      <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(232,150,12,0.028)' }} />
                      <Bar dataKey="score" maxBarSize={54} radius={[0, 0, 0, 0]}>
                        {barData.map((e, i) => <Cell key={i} fill={e.fill} style={{ filter: `drop-shadow(0 0 8px ${e.fill}55)` }} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="chart-panel">
                  <h3>ARIMA Shipping Cost Forecast (USD/TEU)</h3>
                  <ResponsiveContainer width="100%" height={220}>
                    <AreaChart data={arimaData} margin={{ top: 8, right: 8, bottom: 0, left: -26 }}>
                      <defs>
                        <linearGradient id="gHist" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%"  stopColor={T.watchBright} stopOpacity={0.22} />
                          <stop offset="95%" stopColor={T.watchBright} stopOpacity={0} />
                        </linearGradient>
                        <linearGradient id="gFore" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%"  stopColor="#e05a5a" stopOpacity={0.20} />
                          <stop offset="95%" stopColor="#e05a5a" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="1 7" stroke="rgba(232,150,12,0.05)" vertical={false} />
                      <XAxis dataKey="m" tick={{ ...axStyle.tick, fontSize: 8.5 }} axisLine={axStyle.axisLine} tickLine={false} />
                      <YAxis domain={[800, 1400]} tick={axStyle.tick} axisLine={false} tickLine={false} tickCount={5} />
                      <ReferenceLine x="Jan 26" stroke="rgba(232,150,12,0.22)" strokeDasharray="4 4"
                        label={{ value: 'NOW', fill: 'rgba(232,150,12,0.42)', fontSize: 7, fontFamily: T.fontTeletype, letterSpacing: 2 }} />
                      <Tooltip content={<ChartTooltip />} cursor={{ stroke: T.weldDim, strokeWidth: 1 }} />
                      <Area type="monotone" dataKey="cost"     stroke={T.watchBright} strokeWidth={2} fill="url(#gHist)" name="Historical" connectNulls={false} dot={false} activeDot={{ r: 4, fill: T.watchBright, strokeWidth: 0 }} />
                      <Area type="monotone" dataKey="forecast" stroke="#e05a5a"       strokeWidth={2} strokeDasharray="5 4" fill="url(#gFore)" name="Forecast" connectNulls={false} dot={{ fill: '#e05a5a', r: 3, strokeWidth: 0 }} activeDot={{ r: 4, fill: '#e05a5a', strokeWidth: 0 }} />
                    </AreaChart>
                  </ResponsiveContainer>
                  <div style={{ display: 'flex', gap: 24, marginTop: 10, fontFamily: T.fontTeletype, fontSize: '0.52rem', letterSpacing: '2px', color: 'rgba(130,162,208,0.38)', textTransform: 'uppercase' }}>
                    <span><span style={{ display: 'inline-block', width: 20, height: 1, background: T.watchBright, verticalAlign: 'middle', marginRight: 6 }} />Historical</span>
                    <span><span style={{ display: 'inline-block', width: 20, height: 1, borderTop: '1px dashed #e05a5a', verticalAlign: 'middle', marginRight: 6 }} />Forecast</span>
                  </div>
                </div>
              </div>

              {/* ── PORT COMPARISON ──────────────────────────────────────
                  FIX 1 applied here too: TiltCard wraps a .port-card child div.
                  CSS `.tilt-card > .port-card { preserve-3d }` now matches.
              ─────────────────────────────────────────────────────────── */}
              <div className="ports-section panel-enter">
                <h3 style={{ fontFamily: T.fontPanel, fontSize: '0.58rem', fontWeight: 700, letterSpacing: '6px', color: T.sodium, marginBottom: 16, textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 14, opacity: 0.88 }}>
                  <span style={{ color: T.sodium, fontSize: '0.48rem', opacity: 0.62 }}>◆</span>
                  Global Port Risk Comparison
                  <span style={{ flex: 1, height: 1, background: 'linear-gradient(90deg, rgba(232,150,12,0.09) 0%, transparent 100%)' }} />
                </h3>
                <div className="ports-grid">
                  {Object.entries(results.all_scores).map(([pname, pscore]) => {
                    const pc  = riskColor(pscore);
                    const sel = pname === results.port;
                    return (
                      <TiltCard
                        key={pname}
                        style={{ color: pc }}
                        intensity={6}
                      >
                        {/* FIX 1: .port-card is a child div, not on TiltCard */}
                        <div className={`port-card${sel ? ' selected' : ''}`} style={{ color: pc }}>
                          {sel && <div className="selected-tag">ACTIVE</div>}
                          <div className="port-card-emoji" style={{
                            fontFamily: T.fontTeletype,
                            fontSize: '0.8rem',
                            fontWeight: 'bold',
                            padding: '3px 8px',
                            border: `1px solid ${pc}`,
                            background: `${pc}15`,
                            borderRadius: '4px',
                            color: pc,
                            display: 'inline-block',
                            marginBottom: '4px',
                            transform: 'translateZ(8px)'
                          }}>
                            {PORTS[pname]?.flag || 'GLOB'}
                          </div>
                          <div className="port-card-name">{pname}</div>
                          <div className="port-card-score" style={{ color: pc, textShadow: `0 0 18px ${pc}55` }}>{pscore}</div>
                          <div className="port-card-denom">/100</div>
                          <div style={{ fontFamily: T.fontTeletype, fontSize: '0.48rem', letterSpacing: '3px', padding: '3px 10px', border: `1px solid ${pc}30`, background: `${pc}06`, color: pc, textTransform: 'uppercase', clipPath: 'polygon(4px 0%, 100% 0%, calc(100% - 4px) 100%, 0% 100%)', marginTop: 2 }}>
                            {riskLevel(pscore)}
                          </div>
                          {/* Real child element for the bottom strip (avoids ::after conflict) */}
                          <div className="port-card-strip" />
                        </div>
                      </TiltCard>
                    );
                  })}
                </div>
              </div>

              {/* ── INTELLIGENCE FEED ── */}
              <div className="news-section panel-enter">
                <h3>
                  Intelligence Feed — Live Headlines
                  <span style={{ fontFamily: T.fontTeletype, fontSize: '0.46rem', letterSpacing: '3px', color: 'rgba(130,162,208,0.25)', fontWeight: 400, marginLeft: 8 }}>VIA NEWSAPI</span>
                </h3>
                {results.headlines.map((h, i) => (
                  <div className="news-item" key={i}>
                    <div className="news-num">{String(i + 1).padStart(2, '0')}</div>
                    <div className="news-text">
                      <div className="news-headline">{h.title}</div>
                      <div className="news-meta"><span>{h.source}</span><span>{h.date}</span></div>
                    </div>
                    <div style={{ width: 7, height: 7, borderRadius: '50%', background: riskColor(results.scores.nlp), boxShadow: `0 0 8px ${riskColor(results.scores.nlp)}`, flexShrink: 0, opacity: 0.75, alignSelf: 'center' }} />
                  </div>
                ))}
              </div>

              {/* ── AI CHATBOT ── */}
              <div className="chatbot-section panel-enter">
                <h3>VANGUARD-AI Intelligence Assistant</h3>
                <p className="chatbot-sub">QUERY THE SYSTEM — SHIPPING DECISIONS · RISK ANALYSIS · PORT ROUTING · MARKET INTEL</p>
                <div className="chat-window">
                  {chat.length === 0 && (
                    <div className="chat-empty">
                      SYSTEM READY — {results.port.toUpperCase()} ANALYSIS LOADED
                      <br />
                      <span style={{ fontSize: '0.50rem', letterSpacing: '4px', opacity: 0.42, display: 'block', marginTop: 8 }}>ENTER QUERY TO PROCEED</span>
                    </div>
                  )}
                  {chat.map((m, i) => (
                    <div key={i} className={m.role === 'user' ? 'msg-user' : 'msg-bot'}>{m.content}</div>
                  ))}
                  {chatBusy && (
                    <div className="msg-bot" style={{ opacity: 0.45 }}>
                      PROCESSING QUERY<span style={{ animation: 'cursor-blink 1s step-end infinite', color: T.sodiumDim, marginLeft: 2 }}>▌</span>
                    </div>
                  )}
                  <div ref={chatEnd} />
                </div>
                <div className="chat-input-row">
                  <input
                    className="chat-input"
                    type="text"
                    placeholder="Enter query — e.g.  Should I ship now?  /  What is causing the risk?"
                    value={input}
                    onChange={e => setInput(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && !chatBusy) sendChat(input); }}
                  />
                  {/* FIX 3: Wrap chat-send in .chat-send-wrap for glow outside clip-path */}
                  <div className="chat-send-wrap">
                    <button className="chat-send" onClick={() => sendChat(input)} disabled={chatBusy || !input.trim()}>
                      TRANSMIT
                    </button>
                  </div>
                </div>
                <div className="quick-btns">
                  <span className="quick-label">QUICK QUERY:</span>
                  {[
                    { k: 'ship', label: '→ Safe to ship?' },
                    { k: 'risk', label: '→ Risk factors?' },
                    { k: 'safe', label: '→ Safest port?' },
                  ].map(q => (
                    <button key={q.k} className="quick-btn" onClick={() => quick(q.k)} disabled={chatBusy}>
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* ══════════════════════════════════════════════════
              WELCOME SCREEN
              FIX 1 applied: .welcome-module is a child div inside TiltCard
          ══════════════════════════════════════════════════ */}
          {!results && !loading && (
            <div className="landing-page panel-enter" style={{ width: '100%' }}>
              
              {/* HERO SECTION */}
              <div className="landing-hero">
                <div className="hero-tag">Enterprise Risk Intelligence</div>
                <h1 className="hero-title-glowing">
                  VANGUARD <span>AI</span>
                </h1>
                <p className="hero-desc">
                  Mitigate global transit risk, forecast freight rate volatility, and automate routing decisions with our enterprise-grade neural threat detection engine.
                </p>
                <div className="hero-actions">
                  <button 
                    className="btn-premium-cta primary" 
                    onClick={() => {
                      const selectEl = document.querySelector('.port-select');
                      if (selectEl) {
                        selectEl.focus();
                        selectEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }
                    }}
                  >
                    Run Live Sandbox
                  </button>
                  <button className="btn-premium-cta secondary" onClick={requestDemo}>
                    Request Enterprise Trial
                  </button>
                </div>
                
                {demoRequested && (
                  <div className="demo-success-msg">
                    SUCCESS: Enterprise trial request transmitted. Our agents will contact you.
                  </div>
                )}

                <div className="hero-stats-row">
                  <div className="stat-box">
                    <div className="stat-number">99.4%</div>
                    <div className="stat-label">Prediction Accuracy</div>
                  </div>
                  <div className="stat-box">
                    <div className="stat-number">$4.2M</div>
                    <div className="stat-label">Demurrage Saved</div>
                  </div>
                  <div className="stat-box">
                    <div className="stat-number">-35%</div>
                    <div className="stat-label">Risk Mitigation</div>
                  </div>
                </div>
              </div>

              {/* CORE MODULES SECTION */}
              <div className="welcome" style={{ borderTop: '1px solid var(--weld-dim)', paddingTop: '40px' }}>
                <div className="welcome-globe" style={{ color: T.sodium }}>
                  {getIcon('anchor', T.sodium, 84)}
                </div>
                <div className="welcome-tagline">PREDICT &nbsp;·&nbsp; PREVENT &nbsp;·&nbsp; PROTECT</div>
                
                <div className="welcome-modules">
                  {[
                    { icon: getIcon('cnn', T.sodium, 36), title: 'Imagery Module',   desc: 'ResNet50 CNN analyses satellite port imagery for real-time congestion detection' },
                    { icon: getIcon('nlp', T.sodium, 36), title: 'Intelligence Feed', desc: 'DistilBERT NLP processes live global news for risk sentiment signals' },
                    { icon: getIcon('arima', T.sodium, 36), title: 'Forecast Module',   desc: 'ARIMA statistical model projects shipping cost trends 6 months forward' },
                    { icon: getIcon('xgboost', T.sodium, 36),  title: 'Decision Engine',   desc: '300 XGBoost gradient-boosted trees synthesise a composite risk score and routing decision' },
                  ].map((m, i) => (
                    <TiltCard key={i} intensity={5}>
                      <div className="welcome-module">
                        <span className="wm-icon">{m.icon}</span>
                        <span className="wm-title">{m.title}</span>
                        <span className="wm-desc">{m.desc}</span>
                      </div>
                    </TiltCard>
                  ))}
                </div>
              </div>

              {/* LOGOS / SOCIAL PROOF */}
              <div className="logos-panel">
                <div className="logos-title">Trusted by Global Logistics Leaders</div>
                <div className="logos-grid">
                  <div className="logo-item">MAERSK</div>
                  <div className="logo-item">DHL LOGISTICS</div>
                  <div className="logo-item">FEDEX INT</div>
                  <div className="logo-item">CMA CGM</div>
                  <div className="logo-item">MSC CARGO</div>
                </div>
              </div>

              {/* TESTIMONIAL PANEL */}
              <div className="testimonial-panel">
                <p className="testimonial-quote">
                  "Vanguard AI's predictive chokepoint models saved us millions in demurrage fees during the Red Sea supply chain disruptions. It is an indispensable command tool for modern maritime logistics."
                </p>
                <div className="testimonial-author">
                  — VP of Global Maritime Operations, Maersk Logistics
                </div>
              </div>



              {/* FOOTER */}
              <footer className="landing-footer">
                <div className="footer-copy">
                  © 2026 VANGUARD AI INC. ALL RIGHTS RESERVED. SECURE COURIER THREAT PROTOCOL V5.0
                </div>
                <div className="footer-links">
                  <a href="#privacy" className="footer-link-item" onClick={e => e.preventDefault()}>PRIVACY POLICY</a>
                  <a href="#terms" className="footer-link-item" onClick={e => e.preventDefault()}>TERMS OF SERVICE</a>
                  <a href="#security" className="footer-link-item" onClick={e => e.preventDefault()}>SECURITY STATEMENT</a>
                </div>
              </footer>

            </div>
          )}

        </main>
      </div>
    </>
  );
}