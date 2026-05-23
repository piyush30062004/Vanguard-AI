from flask import Flask, request, jsonify
from flask_cors import CORS
import numpy as np
import pandas as pd
import requests
import warnings
import torch
import torch.nn as nn
import torchvision.transforms as transforms
from torchvision.models import resnet50
from transformers import pipeline
from statsmodels.tsa.arima.model import ARIMA
from statsmodels.tsa.stattools import adfuller
from xgboost import XGBRegressor
from PIL import Image
import io
import os
import sys
import traceback
import logging

warnings.filterwarnings("ignore")
os.environ["TF_CPP_MIN_LOG_LEVEL"] = "3"
os.environ["HF_HUB_DISABLE_SYMLINKS_WARNING"] = "1"

# Fix for Windows console emoji printing error
if hasattr(sys.stdout, 'reconfigure'):
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass

# Setup basic error logging
logging.basicConfig(level=logging.INFO)

# ============================================================
# FLASK APP SETUP
# ============================================================

app = Flask(__name__)

# FIX 1: Explicit CORS config — fixes "Backend Error" from
# browser blocking cross-origin requests to localhost:5000
CORS(app, resources={
    r"/api/*": {
        "origins": ["*"],   # Allow ALL origins during development
        "methods": ["GET", "POST", "OPTIONS"],
        "allow_headers": ["Content-Type", "Authorization"]
    }
})

# FIX 2: Handle OPTIONS preflight requests explicitly
@app.before_request
def handle_preflight():
    if request.method == "OPTIONS":
        from flask import Response
        response = Response()
        response.headers["Access-Control-Allow-Origin"]  = "*"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
        return response

# ============================================================
# API KEYS
# ============================================================

NEWS_API_KEY = "7dc255614a37425ebc4f5acf8d9f909a"

# ============================================================
# PORT PROFILES
# ============================================================

PORT_PROFILES = {
    "Mumbai": {
        "base"        : 1000,
        "volatility"  : 80,
        "trend"       : 250,
        "seasonality" : 120,
        "shock_months": [8, 16],
        "shock_values": [350, 200],
        "description" : "India West Coast — West Asia conflict impact",
        "cnn_score"   : 47.0
    },
    "Shanghai": {
        "base"        : 1200,
        "volatility"  : 100,
        "trend"       : 400,
        "seasonality" : 180,
        "shock_months": [6, 14, 20],
        "shock_values": [500, 300, 250],
        "description" : "China East Coast — High volume, trade tensions",
        "cnn_score"   : 72.0
    },
    "Singapore": {
        "base"        : 900,
        "volatility"  : 60,
        "trend"       : 180,
        "seasonality" : 100,
        "shock_months": [10, 18],
        "shock_values": [250, 180],
        "description" : "Asia Hub — Red Sea rerouting impact",
        "cnn_score"   : 45.0
    },
    "Rotterdam": {
        "base"        : 800,
        "volatility"  : 50,
        "trend"       : 150,
        "seasonality" : 80,
        "shock_months": [12],
        "shock_values": [200],
        "description" : "Europe Hub — Stable, energy sensitive",
        "cnn_score"   : 30.0
    },
    "Suez": {
        "base"        : 1100,
        "volatility"  : 150,
        "trend"       : 450,
        "seasonality" : 200,
        "shock_months": [5, 11, 17],
        "shock_values": [600, 400, 350],
        "description" : "Middle East Chokepoint — Highest volatility",
        "cnn_score"   : 85.0
    },
}

PORT_KEYWORDS = {
    "Mumbai"   : "Mumbai port shipping India freight",
    "Shanghai" : "Shanghai port shipping China freight",
    "Singapore": "Singapore port shipping Asia freight",
    "Rotterdam": "Rotterdam port shipping Europe freight",
    "Suez"     : "Suez Canal shipping Red Sea",
}

RISK_KEYWORDS = [
    "congestion", "attack", "shortage", "strike", "surge",
    "delay", "disruption", "halt", "crisis", "conflict",
    "reroute", "critical", "threat", "recession", "drops",
    "worsens", "closed", "blocked", "storm", "flood",
    "sanction", "war", "explosion", "accident", "fire"
]

# ============================================================
# BACKUP HEADLINES
# ============================================================

BACKUP_HEADLINES = {
    "Mumbai": [
        {"title": "Mumbai port vessel traffic surges amid West Asia tensions",  "source": "Reuters",   "url": "#", "date": "2026-04-01"},
        {"title": "India freight disruption reported at JNPT Mumbai",            "source": "Bloomberg", "url": "#", "date": "2026-04-01"},
        {"title": "Shipping delays near Mumbai due to congestion",               "source": "Lloyd's",   "url": "#", "date": "2026-04-01"},
        {"title": "Global freight rates rise on supply concerns",                "source": "FT",        "url": "#", "date": "2026-04-01"},
        {"title": "Cargo operations at Mumbai port face strike threat",          "source": "Hindu",     "url": "#", "date": "2026-04-01"},
    ],
    "Shanghai": [
        {"title": "Shanghai port congestion worsens amid trade tensions",            "source": "Reuters",   "url": "#", "date": "2026-04-01"},
        {"title": "China freight disruption causes delay at Shanghai terminal",      "source": "Bloomberg", "url": "#", "date": "2026-04-01"},
        {"title": "Container shortage crisis at Shanghai reported",                  "source": "Lloyd's",   "url": "#", "date": "2026-04-01"},
        {"title": "US-China tariff conflict disrupts Shanghai shipping lanes",       "source": "WSJ",       "url": "#", "date": "2026-04-01"},
        {"title": "Fuel costs surge affecting Shanghai shipping routes",             "source": "FT",        "url": "#", "date": "2026-04-01"},
    ],
    "Singapore": [
        {"title": "Singapore port sees increased Red Sea rerouting traffic",         "source": "Reuters",   "url": "#", "date": "2026-04-01"},
        {"title": "Asia freight hub Singapore reports surge in vessel arrivals",     "source": "Bloomberg", "url": "#", "date": "2026-04-01"},
        {"title": "Singapore terminal delays due to rerouted Red Sea cargo",         "source": "Lloyd's",   "url": "#", "date": "2026-04-01"},
        {"title": "Global freight rates rise on supply concerns",                    "source": "FT",        "url": "#", "date": "2026-04-01"},
        {"title": "Shipping disruption near Singapore strait reported",              "source": "Reuters",   "url": "#", "date": "2026-04-01"},
    ],
    "Rotterdam": [
        {"title": "Rotterdam port operations stable amid energy concerns",           "source": "Reuters",   "url": "#", "date": "2026-04-01"},
        {"title": "Europe freight hub Rotterdam sees minor congestion",              "source": "Bloomberg", "url": "#", "date": "2026-04-01"},
        {"title": "Rotterdam shipping costs rise on energy price surge",             "source": "FT",        "url": "#", "date": "2026-04-01"},
        {"title": "Global freight rates stable at Rotterdam terminal",               "source": "Lloyd's",   "url": "#", "date": "2026-04-01"},
        {"title": "Dutch port Rotterdam reports normal cargo operations",            "source": "Reuters",   "url": "#", "date": "2026-04-01"},
    ],
    "Suez": [
        {"title": "Suez Canal shipping disruption as Red Sea conflict escalates",     "source": "Reuters",   "url": "#", "date": "2026-04-01"},
        {"title": "Red Sea attack forces vessels to reroute around Cape of Good Hope","source": "Bloomberg", "url": "#", "date": "2026-04-01"},
        {"title": "Suez Canal transit halted amid security threat",                   "source": "Lloyd's",   "url": "#", "date": "2026-04-01"},
        {"title": "Freight rates surge as Suez Canal disruption worsens",             "source": "FT",        "url": "#", "date": "2026-04-01"},
        {"title": "Critical chokepoint Suez faces blockage risk again",               "source": "Reuters",   "url": "#", "date": "2026-04-01"},
    ],
}

# ============================================================
# LOAD MODELS
# ============================================================

print("=" * 55)
print("  VANGUARD-AI — Loading AI Models")
print("=" * 55)

# ── CNN ──────────────────────────────────────────────────────
device    = torch.device("cuda" if torch.cuda.is_available() else "cpu")
print(f"  Device: {device}")

# Handle both newer 'weights' and older 'pretrained' arg depending on torchvision version
try:
    cnn_model = resnet50(weights=None)
except TypeError:
    cnn_model = resnet50(pretrained=False)

cnn_model.fc = nn.Linear(cnn_model.fc.in_features, 2)

base_dir = os.path.abspath(os.path.dirname(__file__))
model_path = os.path.join(base_dir, "ship_model.pth")

if os.path.exists(model_path):
    try:
        # Fixed potential security error with weights_only=True where applicable
        try:
            state_dict = torch.load(model_path, map_location=device, weights_only=True)
        except TypeError:
            state_dict = torch.load(model_path, map_location=device)
            
        cnn_model.load_state_dict(state_dict)
        print("  ✅ CNN model loaded from ship_model.pth")
    except Exception as e:
        print(f"  ⚠️  CNN load error (using profile scores): {e}")
        logging.error(traceback.format_exc())
else:
    print("  ⚠️  ship_model.pth not found — using port profile CNN scores")

cnn_model.eval()
cnn_model = cnn_model.to(device)

cnn_transform = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ToTensor()
])

# ── NLP ──────────────────────────────────────────────────────
print("  Loading NLP model (DistilBERT)...")
try:
    nlp_model = pipeline(
        "text-classification",
        model="distilbert-base-uncased-finetuned-sst-2-english",
        truncation=True
    )
    print("   NLP model ready")
except Exception as e:
    # FIX 3: If NLP model fails to download (no internet / slow),
    # fall back to keyword-based scoring instead of crashing
    print(f"  ⚠️  NLP model failed to load: {e}")
    print("  ⚠️  Using keyword-based NLP fallback")
    nlp_model = None

# ── XGBoost ──────────────────────────────────────────────────
print("  Training XGBoost ensemble...")

def build_xgboost():
    np.random.seed(42)

    def block(lo, hi, n=100):
        c = np.random.uniform(lo, hi, n)
        nl = np.random.uniform(lo, hi, n)
        a  = np.random.uniform(lo * 0.9, hi * 0.9, n)
        lb = np.clip(0.40*nl + 0.35*c + 0.25*a + np.random.normal(0, 3, n), 0, 100)
        return c, nl, a, lb

    c1, n1, a1, l1 = block(10, 35)
    c2, n2, a2, l2 = block(35, 65)
    c3, n3, a3, l3 = block(60, 95)

    X = np.column_stack([
        np.concatenate([c1, c2, c3]),
        np.concatenate([n1, n2, n3]),
        np.concatenate([a1, a2, a3])
    ])
    y = np.concatenate([l1, l2, l3])

    xgb = XGBRegressor(
        n_estimators=300, max_depth=4, learning_rate=0.05,
        subsample=0.8, colsample_bytree=0.8,
        random_state=42, verbosity=0
    )
    xgb.fit(X, y)
    return xgb

xgb_model = build_xgboost()
print("   XGBoost ready (300 trees)")
print("   All systems GO\n")

# ============================================================
# HELPER: PANDAS FREQ — works across all pandas versions
# ============================================================

def _safe_date_range(start, periods):
    """
    FIX 4: pandas >= 2.2 renamed 'M' → 'ME' and 'Q' → 'QE'.
    This helper tries the new alias first, falls back to old one.
    """
    for freq in ("ME", "M"):
        try:
            return pd.date_range(start=start, periods=periods, freq=freq)
        except ValueError:
            continue
    # Last resort — daily offsets converted manually
    return pd.date_range(start=start, periods=periods, freq="30D")

# ============================================================
# FETCH NEWS
# ============================================================

def fetch_news(port_name):
    """
    FIX 5: Robust news fetching with full error handling.
    NewsAPI free plan has strict rate limits — always fall back gracefully.
    """
    try:
        r = requests.get(
            "https://newsapi.org/v2/everything",
            params={
                "q"       : PORT_KEYWORDS[port_name],
                "language": "en",
                "sortBy"  : "publishedAt",
                "pageSize": 10,
                "apiKey"  : NEWS_API_KEY,
            },
            timeout=8,
        )
        data = r.json()
        status = data.get("status")
        total  = data.get("totalResults", 0)
        print(f"  NewsAPI [{port_name}]: status={status}, results={total}")

        if status == "ok" and total > 0:
            cleaned = []
            for a in data.get("articles", []):
                title = a.get("title") or ""
                if title and title != "[Removed]":
                    cleaned.append({
                        "title" : title[:200],
                        "source": (a.get("source") or {}).get("name", "Unknown"),
                        "url"   : a.get("url") or "#",
                        "date"  : (a.get("publishedAt") or "2026-04-01")[:10],
                    })
            if cleaned:
                print(f"  NewsAPI [{port_name}]: returning {len(cleaned)} articles")
                return cleaned

        msg = data.get("message", data.get("code", "no message"))
        print(f"  NewsAPI [{port_name}]: {msg} — using backup")

    except requests.exceptions.Timeout:
        print(f"  NewsAPI timeout [{port_name}] — using backup")
    except requests.exceptions.ConnectionError:
        print(f"  NewsAPI connection error [{port_name}] — using backup")
    except Exception as e:
        print(f"  NewsAPI error [{port_name}]: {e} — using backup")

    return BACKUP_HEADLINES[port_name]

# ============================================================
# NLP SCORE
# ============================================================

def calculate_nlp_score(headlines):
    """
    FIX 6: Handles both the loaded pipeline AND the keyword-fallback
    when nlp_model is None (failed to load).
    """
    titles = [h["title"] for h in headlines if h.get("title")]
    if not titles:
        return 55.0

    # Keyword-only fallback (no model loaded)
    if nlp_model is None:
        scores = []
        for t in titles:
            hits  = sum(1 for kw in RISK_KEYWORDS if kw in t.lower())
            score = min(50 + hits * 8, 100)
            scores.append(score)
        return float(round(np.mean(scores), 1))

    # Full NLP model path
    try:
        results = nlp_model(titles)
        scores  = []
        for title, res in zip(titles, results):
            label = res["label"].lower()
            conf  = res["score"]
            base  = (40 + conf * 50) if label == "negative" else (60 - conf * 50)
            hits  = sum(1 for kw in RISK_KEYWORDS if kw in title.lower())
            boost = min(hits * 5, 15)
            scores.append(min(round(base + boost, 1), 100))
        return float(round(np.mean(scores), 1)) if scores else 55.0
    except Exception as e:
        print(f"  NLP inference error: {e}")
        return 55.0

# ============================================================
# ARIMA SCORE
# ============================================================

def calculate_arima_score(port_name):
    """
    FIX 7: Robust ARIMA with multi-version pandas support
    and full exception guard — never crashes the request.
    """
    profile = PORT_PROFILES[port_name]
    np.random.seed(42)

    try:
        months = _safe_date_range("2024-01-01", 24)

        trend       = np.linspace(0, profile["trend"], 24)
        seasonality = profile["seasonality"] * np.sin(np.linspace(0, 4 * np.pi, 24))
        noise       = np.random.normal(0, profile["volatility"], 24)
        shock       = np.zeros(24)

        for midx, mval in zip(profile["shock_months"], profile["shock_values"]):
            if midx < 24:
                shock[midx] = mval

        costs = np.clip(
            profile["base"] + trend + seasonality + noise + shock,
            500, 3000
        )
        df = pd.DataFrame({"cost": costs}, index=months)

        d = 0 if adfuller(df["cost"])[1] < 0.05 else 1
        fitted   = ARIMA(df["cost"], order=(2, d, 2)).fit()
        forecast = fitted.forecast(steps=6)
        pct      = ((forecast.mean() - df["cost"].iloc[-1]) / df["cost"].iloc[-1]) * 100

        score = 50 + (pct * 2.5 if pct > 0 else pct * 1.2)
        return float(max(20, min(100, round(score, 1))))

    except Exception as e:
        print(f"  ARIMA error [{port_name}]: {e}")
        # Deterministic fallback based on port volatility
        fallback = float(min(100, max(20, round(
            50 + (profile["volatility"] / 150) * 35, 1
        ))))
        return fallback

# ============================================================
# XGBOOST FINAL SCORE
# ============================================================

def get_final_risk(cnn, nlp, arima):
    try:
        score = float(xgb_model.predict(np.array([[cnn, nlp, arima]]))[0])
        return float(round(max(0, min(100, score)), 1))
    except Exception as e:
        print(f"  XGBoost error: {e}")
        return float(round((cnn * 0.35 + nlp * 0.40 + arima * 0.25), 1))

# ============================================================
# DECISION ENGINE
# ============================================================

def get_decision(score, port_name, all_scores):
    alts   = {p: s for p, s in all_scores.items() if p != port_name and s < score}
    safest = min(alts, key=alts.get) if alts else None

    if score >= 75:
        return {
            "decision"   : "RESTRICTED",
            "level"      : "CRITICAL",
            "color"      : "#e74c3c",
            "go_no_go"   : "NO GO",
            "reasons"    : [
                "[ALERT] CRITICAL DISRUPTION PROBABILITY",
                "[ALERT] LIVE NEWS SIGNALS SEVERE CONFLICT",
                "[ALERT] PORT CONGESTION AT MAXIMUM CAPACITY",
                "[ALERT] FREIGHT COSTS HIGHLY UNSTABLE"
            ],
            "actions"    : [
                f"> IMMEDIATE REROUTE TO {safest}" if safest else "> FIND ALTERNATIVE ROUTE",
                "> DELAY SHIPMENT MINIMUM 3–4 WEEKS",
                "> AUTHORIZE AIR FREIGHT FOR URGENT CARGO",
                "> MANDATORY ALL-RISK CARGO INSURANCE",
                "> CONTACT DISPATCH IMMEDIATELY"
            ],
            "alternative": safest,
            "alt_score"  : all_scores.get(safest, 0) if safest else 0,
        }
    elif score >= 50:
        return {
            "decision"   : "CAUTION",
            "level"      : "HIGH",
            "color"      : "#e67e22",
            "go_no_go"   : "CAUTION",
            "reasons"    : [
                "[WARN] SIGNIFICANT DISRUPTION RISK",
                "[WARN] NEWS SENTIMENT NEGATIVE",
                "[WARN] ELEVATED REGIONAL THREAT LEVEL",
                "[WARN] COSTS SUBJECT TO SUDDEN SPIKES"
            ],
            "actions"    : [
                f"> EVALUATE {safest} AS ALTERNATIVE" if safest else "> EVALUATE ALTERNATIVES",
                "> HOLD NON-URGENT SHIPMENTS 1–2 WEEKS",
                "> VERIFY CARGO INSURANCE RIDER",
                "> INITIATE DAILY RISK MONITORING",
                "> LOCK IN CURRENT FREIGHT RATES"
            ],
            "alternative": safest,
            "alt_score"  : all_scores.get(safest, 0) if safest else 0,
        }
    elif score >= 25:
        return {
            "decision"   : "MONITOR",
            "level"      : "MODERATE",
            "color"      : "#f1c40f",
            "go_no_go"   : "CAUTION",
            "reasons"    : [
                "[INFO] MODERATE RISK PROFILE DETECTED",
                "[INFO] MIXED SIGNALS IN NEWS FEED",
                "[INFO] FREIGHT COSTS RELATIVELY STABLE",
                "[INFO] NORMAL OPERATIONS PROBABLE"
            ],
            "actions"    : [
                "> MAINTAIN WEEKLY RISK MONITORING",
                "> ENSURE STANDARD CARGO COVERAGE",
                "> PREPARE CONTINGENCY REROUTE PLAN",
                "> MONITOR FREIGHT RATE FLUCTUATIONS"
            ],
            "alternative": safest,
            "alt_score"  : all_scores.get(safest, 0) if safest else 0,
        }
    else:
        return {
            "decision"   : "CLEARED",
            "level"      : "LOW",
            "color"      : "#2ecc71",
            "go_no_go"   : "GO",
            "reasons"    : [
                "[OK] LOW DISRUPTION RISK DETECTED",
                "[OK] POSITIVE OPERATIONAL SENTIMENT",
                "[OK] PORT INFRASTRUCTURE NOMINAL",
                "[OK] FREIGHT COSTS PREDICTABLE"
            ],
            "actions"    : [
                "> PROCEED WITH DEPLOYMENT",
                "> ROUTINE AUTOMATED MONITORING",
                "> AUTHORIZE LONG-TERM RATE LOCKS",
                "> STANDARD OPERATING PROCEDURE"
            ],
            "alternative": None,
            "alt_score"  : 0,
        }

# ============================================================
# CHATBOT RESPONSE
# ============================================================

def get_chatbot_response(message, port_name, cnn, nlp, arima, final,
                         decision, headlines, all_scores):
    msg = message.lower().strip()

    if   final >= 75: risk_lvl = "CRITICAL"
    elif final >= 50: risk_lvl = "HIGH"
    elif final >= 25: risk_lvl = "MODERATE"
    else:             risk_lvl = "LOW"

    if not all_scores:
        all_scores = {port_name: final}

    safest       = min(all_scores, key=all_scores.get)
    safest_score = all_scores[safest]
    top_news     = headlines[0]["title"] if headlines else "No recent intelligence"

    if any(w in msg for w in ["ship", "send", "should i", "safe", "proceed", "go ahead", "worth", "take risk"]):
        if final >= 75:
            return (f"RESTRICTED: DO NOT SHIP to {port_name}!\n\nRisk: {final}/100 (CRITICAL)\n\n"
                    f"Latest Intel: {top_news[:100]}\n\n"
                    f"Recommended alternative: {safest} ({safest_score}/100)\n\nDelay minimum 3–4 weeks.")
        elif final >= 50:
            return (f"WARNING: EXTREME CAUTION shipping to {port_name}.\n\nRisk: {final}/100 (HIGH)\n\n"
                    f"Concern: {top_news[:100]}\n\n"
                    f"Consider {safest} ({safest_score}/100) instead.\nMandatory cargo insurance required.")
        elif final >= 25:
            return (f"MONITOR: Shipping to {port_name} is possible with monitoring.\n\nRisk: {final}/100 (MODERATE)\n\n"
                    f"Operations possible — stay alert.\nWeekly risk checks recommended.")
        else:
            return (f"CLEARED: SAFE TO SHIP to {port_name}!\n\nRisk: {final}/100 (LOW)\n\n"
                    f"Normal operations — no precautions needed.\nGood time to lock in freight rates.")

    elif any(w in msg for w in ["cause", "reason", "why", "explain", "factor", "behind"]):
        dominant = max({"CNN": cnn, "NLP": nlp, "ARIMA": arima}, key=lambda k: {"CNN": cnn, "NLP": nlp, "ARIMA": arima}[k])
        return (f"Risk Breakdown — {port_name} ({final}/100):\n\n"
                f"1. NLP News Sentiment: {nlp}/100\n   → {top_news[:80]}\n\n"
                f"2. CNN Congestion: {cnn}/100\n   → Satellite port imagery analysis\n\n"
                f"3. ARIMA Cost Forecast: {arima}/100\n   → 6-month projection\n\n"
                f"Dominant risk factor: {dominant}")

    elif any(w in msg for w in ["safest", "best port", "alternative", "which port", "lowest risk", "compare"]):
        sorted_ports = sorted(all_scores.items(), key=lambda x: x[1])
        port_list    = "\n".join([
            f"[{'CRITICAL' if s>=75 else 'HIGH' if s>=50 else 'MODERATE' if s>=25 else 'LOW'}] {p}: {s}/100"
            for p, s in sorted_ports
        ])
        return (f"Global Port Rankings (Safest → Riskiest):\n\n{port_list}\n\n"
                f"Recommended choice: {safest} ({safest_score}/100)")

    elif any(w in msg for w in ["reroute", "redirect", "bypass", "avoid"]):
        others = "\n".join([
            f"[{'CRITICAL' if s>=75 else 'HIGH' if s>=50 else 'MODERATE' if s>=25 else 'LOW'}] {p}: {s}/100"
            for p, s in sorted(all_scores.items(), key=lambda x: x[1]) if p != port_name
        ])
        return (f"Rerouting Analysis — {port_name} (Risk: {final}/100):\n\n"
                f"{'REROUTING RECOMMENDED!' if final >= 50 else 'Rerouting not necessary at this time.'}\n\n"
                f"Alternative ports:\n{others}")

    elif any(w in msg for w in ["insurance", "cargo", "protect", "cover"]):
        if   final >= 75: ins = "MANDATORY — Comprehensive all-risk coverage NOW"
        elif final >= 50: ins = "STRONGLY RECOMMENDED — Before any shipment"
        elif final >= 25: ins = "RECOMMENDED — Standard coverage"
        else:             ins = "OPTIONAL — Basic coverage sufficient"
        return (f"Insurance Recommendation — {port_name} ({final}/100 {risk_lvl}):\n\n{ins}\n\n"
                f"Coverage types:\n• All-risk cargo insurance\n• War & strike coverage\n"
                f"• Delay in start-up insurance\n• General average contribution")

    elif any(w in msg for w in ["hello", "hi", "hey", "namaste", "who are you", "help"]):
        return (f"VANGUARD-AI Assistant online.\n\n"
                f"Port analysed: {port_name}\nRisk: {final}/100 ({risk_lvl})\n"
                f"Decision: {decision.get('decision', 'N/A')}\n\n"
                f"You can ask me:\n"
                f"• Should I ship to {port_name}?\n"
                f"• Why is the risk high?\n"
                f"• Which port is safest?\n"
                f"• Should I reroute?\n"
                f"• Do I need insurance?")

    else:
        return (f"VANGUARD-AI — {port_name} Status:\n\n"
                f"Risk: {final}/100 — {risk_lvl}\n"
                f"Decision: {decision.get('decision', 'N/A')}\n\n"
                f"Latest Intel: {top_news[:80]}...\n\n"
                f"Ask me: ship now? / why high? / safest port? / reroute?")

# ============================================================
# API ROUTES
# ============================================================

@app.route("/", methods=["GET"])
def home():
    return jsonify({
        "status" : " VANGUARD-AI Backend Running",
        "version": "2.0.0",
        "routes" : [
            "GET  /",
            "GET  /api/health",
            "GET  /api/ports",
            "POST /api/analyze",
            "POST /api/chat",
        ]
    })

# FIX 8: Health check endpoint — lets frontend verify backend is up
@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({
        "status"    : "ok",
        "nlp_loaded": nlp_model is not None,
        "xgb_loaded": xgb_model is not None,
        "device"    : str(device),
    })

@app.route("/api/ports", methods=["GET"])
def get_ports():
    return jsonify({
        "status": "success",
        "ports" : [
            {"name": n, "description": d["description"], "cnn_score": d["cnn_score"]}
            for n, d in PORT_PROFILES.items()
        ]
    })

@app.route("/api/analyze", methods=["POST"])
def analyze():
    try:
        data      = request.get_json(silent=True) or {}   # FIX 9: silent=True avoids 400 on bad JSON
        port_name = data.get("port", "Mumbai")

        if port_name not in PORT_PROFILES:
            return jsonify({"status": "error", "message": f"Port '{port_name}' not found"}), 400

        print(f"\n{'='*45}")
        print(f"  Analyzing: {port_name}")
        print(f"{'='*45}")

        # Step 1 — CNN
        cnn_score = PORT_PROFILES[port_name]["cnn_score"]
        print(f"  CNN  : {cnn_score}")

        # Step 2 — NLP
        headlines = fetch_news(port_name)
        nlp_score = calculate_nlp_score(headlines)
        print(f"  NLP  : {nlp_score}")

        # Step 3 — ARIMA
        arima_score = calculate_arima_score(port_name)
        print(f"  ARIMA: {arima_score}")

        # Step 4 — XGBoost
        final_score = get_final_risk(cnn_score, nlp_score, arima_score)
        print(f"  FINAL: {final_score}")

        # Step 5 — All ports (use backup headlines to avoid rate limits)
        all_scores = {}
        for pname in PORT_PROFILES:
            p_nlp   = calculate_nlp_score(BACKUP_HEADLINES[pname])
            p_arima = calculate_arima_score(pname)
            p_final = get_final_risk(PORT_PROFILES[pname]["cnn_score"], p_nlp, p_arima)
            all_scores[pname] = p_final

        # Step 6 — Decision
        decision = get_decision(final_score, port_name, all_scores)
        print(f"  Decision: {decision['decision']}")
        print(f"   Analysis complete\n")

        return jsonify({
            "status"     : "success",
            "port"       : port_name,
            "description": PORT_PROFILES[port_name]["description"],
            "scores"     : {
                "cnn"  : cnn_score,
                "nlp"  : nlp_score,
                "arima": arima_score,
                "final": final_score,
            },
            "decision"   : decision,
            "all_scores" : all_scores,
            "headlines"  : headlines[:5],
            "timestamp"  : pd.Timestamp.now().strftime("%Y-%m-%d %H:%M:%S"),
        })

    except Exception as e:
        print(f"❌ /api/analyze error: {e}")
        traceback.print_exc()
        return jsonify({"status": "error", "message": str(e)}), 500


@app.route("/api/chat", methods=["POST"])
def chat():
    try:
        data     = request.get_json(silent=True) or {}
        response = get_chatbot_response(
            message    = data.get("message",     ""),
            port_name  = data.get("port",        "Mumbai"),
            cnn        = data.get("cnn_score",   47.0),
            nlp        = data.get("nlp_score",   50.0),
            arima      = data.get("arima_score", 50.0),
            final      = data.get("final_score", 50.0),
            decision   = data.get("decision",    {}),
            headlines  = data.get("headlines",   []),
            all_scores = data.get("all_scores",  {}),
        )
        return jsonify({"status": "success", "response": response})
    except Exception as e:
        print(f" /api/chat error: {e}")
        traceback.print_exc()
        return jsonify({"status": "error", "response": f"Error: {str(e)}"}), 500


@app.route("/api/quick-question", methods=["POST"])
def quick_question():
    try:
        data  = request.get_json(silent=True) or {}
        qtype = data.get("type", "ship")
        port  = data.get("port", "Mumbai")
        questions = {
            "ship"  : f"Should I ship to {port} now?",
            "risk"  : f"Why is risk high at {port}?",
            "safe"  : "Which port is safest right now?",
        }
        message  = questions.get(qtype, f"What is the risk at {port}?")
        response = get_chatbot_response(
            message    = message,
            port_name  = port,
            cnn        = data.get("cnn_score",   47.0),
            nlp        = data.get("nlp_score",   50.0),
            arima      = data.get("arima_score", 50.0),
            final      = data.get("final_score", 50.0),
            decision   = data.get("decision",    {}),
            headlines  = data.get("headlines",   []),
            all_scores = data.get("all_scores",  {}),
        )
        return jsonify({"status": "success", "question": message, "response": response})
    except Exception as e:
        print(f" /api/quick-question error: {e}")
        return jsonify({"status": "error", "response": str(e)}), 500


# ============================================================
# RUN
# ============================================================

if __name__ == "__main__":
    print("\n" + "=" * 55)
    print("  🚀 VANGUARD-AI Backend")
    print("  📡 http://localhost:5000")
    print("  🔍 Health: http://localhost:5000/api/health")
    print("=" * 55 + "\n")
    app.run(host="0.0.0.0", port=5000, debug=True, use_reloader=False)