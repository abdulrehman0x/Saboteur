// Onboarding Gate — Crime Scene Magnifying Lens & Firebase Auth Access Pass

const FIREBASE_APP_CDN = 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
const FIREBASE_AUTH_CDN = 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';

const AMBIENT_COLUMNS = [
  [
    { ln: '01', text: 'CASE_FILE = "SB-1974-09"', cls: 'tok-str' },
    { ln: '02', text: 'def audit_bounds(samples):', cls: 'tok-fn' },
    { ln: '03', text: '    # scan arithmetic & boundary ops', cls: 'tok-cmt' },
    { ln: '04', text: '    flagged = []', cls: '' },
    { ln: '05', text: '    for idx, val in enumerate(samples):', cls: 'tok-kw' },
    { ln: '06', text: '        if val is None:', cls: 'tok-kw' },
    { ln: '07', text: '            continue', cls: 'tok-kw' },
    { ln: '08', text: '        if val < 0 or val > 100:', cls: 'tok-kw' },
    { ln: '09', text: '            flagged.append((idx, val))', cls: '' },
    { ln: '10', text: '    return flagged', cls: 'tok-kw' },
    { ln: '11', text: '', cls: '' },
    { ln: '12', text: '# EXAMINER: ALL TIMESTAMPS UTC', cls: 'tok-cmt' },
    { ln: '13', text: 'TOLERANCE = 0.0001', cls: 'tok-num' },
    { ln: '14', text: 'def check_ledger(rows, limit):', cls: 'tok-fn' },
    { ln: '15', text: '    total = 0', cls: 'tok-num' },
    { ln: '16', text: '    for r in rows:', cls: 'tok-kw' },
    { ln: '17', text: '        if r["verified"] is True:', cls: 'tok-kw' },
    { ln: '18', text: '            total += r["amount"]', cls: '' },
    { ln: '19', text: '    return total <= limit', cls: 'tok-kw' },
    { ln: '20', text: '', cls: '' },
    { ln: '21', text: 'ASSERT_CASES = [100, 250, 50, 80]', cls: 'tok-num' },
    { ln: '22', text: 'STAGE_HASH = "e4b9a02f"', cls: 'tok-str' },
    { ln: '23', text: 'TRACE_MODE = False', cls: 'tok-kw' },
    { ln: '24', text: 'MAX_MUTATIONS = 3', cls: 'tok-num' },
  ],
  [
    { ln: '25', text: '# LAB RUN: PYODIDE SANDBOXED WORKER', cls: 'tok-cmt' },
    { ln: '26', text: 'def slice_window(seq, start, end):', cls: 'tok-fn' },
    { ln: '27', text: '    if start < 0 or end > len(seq):', cls: 'tok-kw' },
    { ln: '28', text: '        return []', cls: 'tok-kw' },
    { ln: '29', text: '    return seq[start:end]', cls: 'tok-kw' },
    { ln: '30', text: '', cls: '' },
    { ln: '31', text: 'def clamp_ratio(x):', cls: 'tok-fn' },
    { ln: '32', text: '    if x < 0.0:', cls: 'tok-kw' },
    { ln: '33', text: '        return 0.0', cls: 'tok-num' },
    { ln: '34', text: '    if x > 1.0:', cls: 'tok-kw' },
    { ln: '35', text: '        return 1.0', cls: 'tok-num' },
    { ln: '36', text: '    return x', cls: 'tok-kw' },
    { ln: '37', text: '', cls: '' },
    { ln: '38', text: '# WITNESS NOTE: BOUNDARY DRIFT AT 0', cls: 'tok-cmt' },
    { ln: '39', text: 'ENGINE_SEED = 1974', cls: 'tok-num' },
    { ln: '40', text: 'EVIDENCE_SEAL = "INTACT"', cls: 'tok-str' },
    { ln: '41', text: 'def checksum(items):', cls: 'tok-fn' },
    { ln: '42', text: '    acc = 1', cls: 'tok-num' },
    { ln: '43', text: '    for item in items:', cls: 'tok-kw' },
    { ln: '44', text: '        acc = (acc * 31 + item) % 997', cls: 'tok-num' },
    { ln: '45', text: '    return acc', cls: 'tok-kw' },
    { ln: '46', text: '', cls: '' },
    { ln: '47', text: 'PROTOCOL = "VIVA-01"', cls: 'tok-str' },
    { ln: '48', text: 'STATUS = "QUARANTINED"', cls: 'tok-str' },
  ],
  [
    { ln: '49', text: 'def normalize_score(raw, max_pts):', cls: 'tok-fn' },
    { ln: '50', text: '    if max_pts <= 0:', cls: 'tok-kw' },
    { ln: '51', text: '        return None', cls: 'tok-kw' },
    { ln: '52', text: '    return round(raw / max_pts, 4)', cls: 'tok-kw' },
    { ln: '53', text: '', cls: '' },
    { ln: '54', text: '# DOSSIER CHAIN OF CUSTODY', cls: 'tok-cmt' },
    { ln: '55', text: 'AGENTS = ("PY", "JS", "CPP")', cls: 'tok-str' },
    { ln: '56', text: 'TIMEOUT_MS = 2500', cls: 'tok-num' },
    { ln: '57', text: 'def pair_diff(a, b):', cls: 'tok-fn' },
    { ln: '58', text: '    if len(a) != len(b):', cls: 'tok-kw' },
    { ln: '59', text: '        return -1', cls: 'tok-num' },
    { ln: '60', text: '    return sum(x != y for x, y in zip(a, b))', cls: 'tok-kw' },
    { ln: '61', text: '', cls: '' },
    { ln: '62', text: '# SEAL: DO NOT DISTRIBUTE KEYS', cls: 'tok-cmt' },
    { ln: '63', text: 'CLEARANCE = "GUEST_OR_AUTH"', cls: 'tok-str' },
    { ln: '64', text: 'def is_valid_port(port):', cls: 'tok-fn' },
    { ln: '65', text: '    return 1 <= port <= 65535', cls: 'tok-kw' },
    { ln: '66', text: '', cls: '' },
    { ln: '67', text: 'EXAMINER_ID = "LAB-4B"', cls: 'tok-str' },
    { ln: '68', text: 'LOG_LEVEL = "STRICT"', cls: 'tok-str' },
    { ln: '69', text: 'SAMPLE_RATE = 0.2', cls: 'tok-num' },
    { ln: '70', text: 'OUTPUT_MATCH = False', cls: 'tok-kw' },
    { ln: '71', text: 'RETRY_ALLOWED = True', cls: 'tok-kw' },
    { ln: '72', text: '# END DOSSIER EXCERPT', cls: 'tok-cmt' },
  ],
];

const SUSPECT_LINES = [
  {
    ln: '01',
    tokens: [
      { text: 'def ', cls: 'tok-kw' },
      { text: 'discount', cls: 'tok-fn' },
      { text: '(price, rate):', cls: '' },
    ],
    raw: 'def discount(price, rate):',
    note: '[EX-01] SIGNATURE MATCH',
    sabotaged: false,
  },
  {
    ln: '02',
    tokens: [{ text: '    # expected: 0.0 <= rate <= 1.0 is valid', cls: 'tok-cmt' }],
    raw: '    # expected: 0.0 <= rate <= 1.0 is valid',
    note: '[EX-02] SPEC NOTE',
    sabotaged: false,
  },
  {
    ln: '03',
    tokens: [
      { text: '    if ', cls: 'tok-kw' },
      { text: 'rate <= ', cls: '' },
      { text: '0', cls: 'tok-num' },
      { text: ' or ', cls: 'tok-kw' },
      { text: 'rate > ', cls: '' },
      { text: '1', cls: 'tok-num' },
      { text: ':', cls: '' },
    ],
    raw: '    if rate <= 0 or rate > 1:',
    note: '[EX-03] TAMPERED: <= REJECTS RATE 0',
    sabotaged: true,
  },
  {
    ln: '04',
    tokens: [
      { text: '        return ', cls: 'tok-kw' },
      { text: 'None', cls: 'tok-kw' },
    ],
    raw: '        return None',
    note: '[EX-04] EARLY RETURN',
    sabotaged: false,
  },
  {
    ln: '05',
    tokens: [
      { text: '    return ', cls: 'tok-kw' },
      { text: 'price * (', cls: '' },
      { text: '1', cls: 'tok-num' },
      { text: ' - rate)', cls: '' },
    ],
    raw: '    return price * (1 - rate)',
    note: '[EX-05] ARITHMETIC CLEAN',
    sabotaged: false,
  },
  {
    ln: '06',
    tokens: [
      { text: 'print(discount(', cls: '' },
      { text: '80', cls: 'tok-num' },
      { text: ', ', cls: '' },
      { text: '0', cls: 'tok-num' },
      { text: '))  ', cls: '' },
      { text: '# expected 80.0, got None', cls: 'tok-cmt' },
    ],
    raw: 'print(discount(80, 0))  # expected 80.0, got None',
    note: '[EX-06] FAILING CASE',
    sabotaged: false,
  },
];

const gate = document.getElementById('onboarding-gate');
const appShell = document.getElementById('app-shell');
const paperLayer = document.getElementById('scene-paper-layer');
const lensLayer = document.getElementById('scene-lens-layer');
const exhibitPaperCard = document.getElementById('exhibit-paper-card');
const exhibitPaperRows = document.getElementById('exhibit-paper-rows');
const clueStatus = document.getElementById('crime-clue-status');
const sceneStampSlot = document.getElementById('scene-stamp-slot');

const authSessionBanner = document.getElementById('auth-session-banner');
const authUserLabel = document.getElementById('auth-user-label');
const authContinueBtn = document.getElementById('auth-continue-btn');
const authSignoutBtn = document.getElementById('auth-signout-btn');
const authControlsPanel = document.getElementById('auth-controls-panel');
const authGoogleBtn = document.getElementById('auth-google-btn');
const tabSignIn = document.getElementById('tab-signin');
const tabSignUp = document.getElementById('tab-signup');
const authForm = document.getElementById('auth-email-form');
const authEmailInput = document.getElementById('auth-email');
const authPasswordInput = document.getElementById('auth-password');
const authSubmitBtn = document.getElementById('auth-submit-btn');
const authErrorBox = document.getElementById('auth-error-box');
const authOfflineNote = document.getElementById('auth-offline-note');
const authGuestBtn = document.getElementById('auth-guest-btn');
const passClearedSlot = document.getElementById('pass-cleared-slot');

let lensClueStatus = null;
let lensForegroundGrid = null;
let authMode = 'signin';
let firebaseAuth = null;
let firebaseHelpers = null;
let firebaseReady = false;
let isAuthActionInFlight = false;
let isEntering = false;
let sceneVerified = false;
let audioCtx = null;

let driftRaf = null;
let pointerActive = false;
let lastPointerTime = 0;

function prefersReducedMotion() {
  return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function playTone(freqHz, durationSec, peakGain = 0.08) {
  try {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    if (!audioCtx) {
      audioCtx = new AudioCtor();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqHz, now);
    gain.gain.setValueAtTime(peakGain, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  } catch {
    // Ignore blocked audio contexts cleanly
  }
}

function setLensPositionPx(x, y) {
  if (!gate) return;
  gate.style.setProperty('--lens-x', `${Math.round(x)}px`);
  gate.style.setProperty('--lens-y', `${Math.round(y)}px`);
}

function focusLensOnElement(el) {
  if (!gate || !el) return;
  const gateRect = gate.getBoundingClientRect();
  const rect = el.getBoundingClientRect();
  if (!gateRect.width || !rect.width) return;
  const cx = rect.left - gateRect.left + Math.min(rect.width * 0.45, 220);
  const cy = rect.top - gateRect.top + rect.height / 2;
  setLensPositionPx(cx, cy);
}

function parkLensOnSabotage() {
  const targetHit = exhibitPaperRows?.querySelector('[data-sabotaged="true"]');
  if (targetHit) {
    focusLensOnElement(targetHit);
  } else if (gate) {
    const rect = gate.getBoundingClientRect();
    setLensPositionPx(rect.width * 0.28 || 320, rect.height * 0.56 || 420);
  }
}

function buildBackdropGrid(highlighted) {
  const backdrop = document.createElement('div');
  backdrop.className = 'scene-backdrop-grid';

  AMBIENT_COLUMNS.forEach((colLines, idx) => {
    const col = document.createElement('div');
    col.className =
      idx === 1
        ? 'scene-backdrop-col scene-backdrop-col--center'
        : idx === 2
          ? 'scene-backdrop-col scene-backdrop-col--right'
          : 'scene-backdrop-col';

    colLines.forEach((entry) => {
      const row = document.createElement('div');
      row.className = 'scene-raw-line';

      const ln = document.createElement('span');
      ln.className = 'scene-raw-ln';
      ln.textContent = entry.ln;

      const txt = document.createElement('span');
      if (highlighted && entry.cls) {
        txt.className = entry.cls;
      }
      txt.textContent = entry.text;

      row.append(ln, txt);
      col.appendChild(row);
    });

    backdrop.appendChild(col);
  });

  return backdrop;
}

function buildPaperBackdrop() {
  if (!paperLayer) return;
  const canvas = document.createElement('div');
  canvas.className = 'scene-canvas';
  canvas.appendChild(buildBackdropGrid(false));
  paperLayer.replaceChildren(canvas);
}

function createCodeRowContent(line, highlighted) {
  const left = document.createElement('div');
  left.className = 'scene-code-left';

  const ln = document.createElement('span');
  ln.className = 'scene-ln';
  ln.textContent = line.ln;

  const code = document.createElement('span');
  code.className = 'scene-code-text';
  if (highlighted) {
    line.tokens.forEach((tok) => {
      if (tok.cls) {
        const span = document.createElement('span');
        span.className = tok.cls;
        span.textContent = tok.text;
        code.appendChild(span);
      } else {
        code.appendChild(document.createTextNode(tok.text));
      }
    });
  } else {
    code.textContent = line.raw;
  }

  left.append(ln, code);

  const note = document.createElement('span');
  note.className = 'scene-examiner-note';
  note.textContent = line.note;

  return [left, note];
}

function buildExhibitPaperRows() {
  if (!exhibitPaperRows) return;
  const buttons = SUSPECT_LINES.map((line) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'crime-line-hit scene-code-row';
    btn.dataset.ln = line.ln;
    btn.dataset.sabotaged = line.sabotaged ? 'true' : 'false';
    btn.setAttribute('aria-label', `Inspect line ${line.ln}: ${line.raw.trim()}`);
    btn.append(...createCodeRowContent(line, false));

    btn.addEventListener('focus', () => {
      pointerActive = true;
      lastPointerTime = performance.now();
      focusLensOnElement(btn);
      lensLayer
        ?.querySelector(`.scene-code-row[data-ln="${line.ln}"]`)
        ?.classList.add('is-focused-row');
    });
    btn.addEventListener('blur', () => {
      lensLayer
        ?.querySelector(`.scene-code-row[data-ln="${line.ln}"]`)
        ?.classList.remove('is-focused-row');
    });

    btn.addEventListener('click', () => handleLineInspect(line, btn));
    return btn;
  });

  exhibitPaperRows.replaceChildren(...buttons);
}

function buildLensLayer() {
  if (!lensLayer) return;

  const canvas = document.createElement('div');
  canvas.className = 'scene-canvas';
  canvas.appendChild(buildBackdropGrid(true));

  const fgMirror = document.createElement('div');
  fgMirror.className = 'onboarding-foreground lens-foreground-grid';

  const leftMirror = document.createElement('div');
  leftMirror.className = 'onboarding-left';

  const heroMirror = document.createElement('div');
  heroMirror.className = 'onboarding-hero onboarding-hero--lens';

  const kicker = document.createElement('p');
  kicker.className = 'onboarding-kicker';
  kicker.textContent = 'EVIDENCE FILE // SABOTEUR LAB';

  const headline = document.createElement('h2');
  headline.className = 'onboarding-headline';
  headline.textContent = 'Someone tampered with your code.';

  const sub = document.createElement('p');
  sub.className = 'onboarding-sub';
  sub.textContent = 'Find the sabotaged line.';

  const clueMirror = document.createElement('p');
  clueMirror.className = 'crime-clue-status';
  clueMirror.textContent =
    clueStatus?.textContent?.trim() ||
    'SWEEP MAGNIFIER OVER THE CODE · CLICK OR TAB TO THE SABOTAGED LINE';
  lensClueStatus = clueMirror;

  heroMirror.append(kicker, headline, sub, clueMirror);

  const suspectBox = document.createElement('div');
  suspectBox.className = 'scene-suspect-box scene-suspect-box--lens';

  const suspectHeader = document.createElement('div');
  suspectHeader.className = 'scene-suspect-header';
  suspectHeader.textContent = 'EXHIBIT A // SRC / user_function.py — INSPECT BOUNDARY LOGIC';

  const suspectRows = document.createElement('div');
  suspectRows.className = 'scene-suspect-rows';

  SUSPECT_LINES.forEach((line) => {
    const row = document.createElement('div');
    row.className = 'scene-code-row';
    row.dataset.ln = line.ln;
    if (line.sabotaged) {
      row.classList.add('is-sabotaged-line');
    }
    row.append(...createCodeRowContent(line, true));
    suspectRows.appendChild(row);
  });

  suspectBox.append(suspectHeader, suspectRows);
  leftMirror.append(heroMirror, suspectBox);

  const rightSpacer = document.createElement('div');
  rightSpacer.className = 'lens-pass-spacer';

  fgMirror.append(leftMirror, rightSpacer);
  lensForegroundGrid = fgMirror;
  canvas.appendChild(fgMirror);
  lensLayer.replaceChildren(canvas);
}

function slamCrimeVerifiedStamp() {
  if (!sceneStampSlot) return;

  sceneStampSlot.replaceChildren();

  const overlay = document.createElement('div');
  overlay.className = 'panel-stamp-overlay';

  const sweep = document.createElement('div');
  sweep.className = 'verified-sweep-line';

  const sizer = document.createElement('div');
  sizer.className = 'stamp-sizer';
  const availWidth = Math.max(240, sceneStampSlot.clientWidth - 40);
  if (availWidth < 680) {
    sizer.style.transform = `scale(${Math.max(0.45, availWidth / 680).toFixed(3)})`;
  }

  const stamp = document.createElement('div');
  stamp.className = 'panel-stamp panel-stamp--verified is-dropping';
  stamp.textContent = 'VERIFIED';

  sizer.appendChild(stamp);
  overlay.append(sweep, sizer);
  sceneStampSlot.appendChild(overlay);

  playTone(880, 0.18, 0.08);

  window.setTimeout(() => {
    stamp.classList.remove('is-dropping');
    stamp.classList.add('is-watermark');
    sweep.classList.add('is-fading');
  }, 560);

  window.setTimeout(() => {
    sceneStampSlot.replaceChildren();
  }, 2400);
}

function setClueStatusText(text, tone) {
  for (const el of [clueStatus, lensClueStatus]) {
    if (!el) continue;
    el.dataset.tone = tone;
    el.textContent = text;
  }
}

function handleLineInspect(line, btn) {
  focusLensOnElement(btn);

  if (line.sabotaged) {
    if (sceneVerified) {
      return;
    }
    sceneVerified = true;
    document.querySelectorAll(`.scene-code-row[data-ln="${line.ln}"]`).forEach((row) => {
      row.classList.add('is-verified-row');
      const note = row.querySelector('.scene-examiner-note');
      if (note) {
        note.textContent = '[VERIFIED] <= REJECTED ZERO';
      }
    });
    setClueStatusText(
      'VERIFIED — LINE 03 SABOTAGE FOUND (<= REJECTS RATE 0). SIGN IN OR CONTINUE AS GUEST.',
      'verified'
    );
    slamCrimeVerifiedStamp();
    return;
  }

  if (!sceneVerified) {
    setClueStatusText(
      `LINE ${line.ln} CLEAN — KEEP INSPECTING THE CONDITIONAL BOUNDARY.`,
      'sabotage'
    );
  }
}

function syncScrollOffset() {
  if (!lensForegroundGrid || !gate) return;
  const scrollY = gate.scrollTop || 0;
  lensForegroundGrid.style.transform = scrollY > 0 ? `translateY(${-scrollY}px)` : '';
}

function startLensLoop() {
  if (!gate) return;

  if (prefersReducedMotion()) {
    parkLensOnSabotage();
    return;
  }

  const start = performance.now();

  const tick = (now) => {
    if (!gate || !gate.isConnected || isEntering) {
      driftRaf = null;
      return;
    }

    const idleMs = now - lastPointerTime;
    const isTouchLike = window.matchMedia && window.matchMedia('(hover: none)').matches;
    if (!pointerActive || isTouchLike || idleMs > 4200) {
      const box = exhibitPaperCard?.getBoundingClientRect();
      const gateRect = gate.getBoundingClientRect();
      if (box && gateRect.width && gateRect.height) {
        const t = (now - start) * 0.00055;
        const centerX = box.left - gateRect.left + box.width * 0.46;
        const centerY = box.top - gateRect.top + box.height * 0.56;
        const ampX = Math.max(85, Math.min(180, box.width * 0.34));
        const ampY = Math.max(45, Math.min(92, box.height * 0.38));
        const x = centerX + Math.sin(t * 1.15) * ampX;
        const y = centerY + Math.sin(t * 1.9 + 0.7) * ampY;
        setLensPositionPx(x, y);
      }
    }

    driftRaf = window.requestAnimationFrame(tick);
  };

  driftRaf = window.requestAnimationFrame(tick);
}

function wireLensPointer() {
  if (!gate) return;

  gate.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    pointerActive = true;
    lastPointerTime = performance.now();
    const rect = gate.getBoundingClientRect();
    setLensPositionPx(e.clientX - rect.left, e.clientY - rect.top);
  });

  gate.addEventListener('pointerleave', () => {
    pointerActive = false;
  });

  gate.addEventListener('scroll', syncScrollOffset, { passive: true });

  window.addEventListener('resize', () => {
    syncScrollOffset();
    if (prefersReducedMotion()) {
      parkLensOnSabotage();
    }
  });
}

function showError(message) {
  if (!authErrorBox) return;
  if (!message) {
    authErrorBox.hidden = true;
    authErrorBox.textContent = '';
    return;
  }
  authErrorBox.textContent = message;
  authErrorBox.hidden = false;
}

function showOfflineNote(message) {
  if (!authOfflineNote) return;
  if (!message) {
    authOfflineNote.hidden = true;
    authOfflineNote.textContent = '';
    return;
  }
  authOfflineNote.textContent = message;
  authOfflineNote.hidden = false;
}

function mapAuthError(err) {
  if (!navigator.onLine) {
    return 'No internet connection. Reconnect to sign in, or continue as guest.';
  }
  const code = err && typeof err.code === 'string' ? err.code : '';
  switch (code) {
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password. Try again or switch to Create Account.';
    case 'auth/user-not-found':
      return 'No account matches that email. Switch to Create Account to register.';
    case 'auth/email-already-in-use':
      return 'An account already exists with this email. Switch to Sign In.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in popup was closed before finishing. Try again or continue as guest.';
    case 'auth/popup-blocked':
      return 'Popup was blocked by your browser. Allow popups or use email / guest entry.';
    case 'auth/network-request-failed':
      return 'No internet connection. Check your connection or continue as guest.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized in Firebase Authentication settings. Continue as guest works anytime.';
    case 'auth/operation-not-allowed':
      return 'Email/password sign-in is not enabled yet in Firebase Console. Enable it under Sign-in method, or use Google / Guest.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a moment and try again, or continue as guest.';
    default:
      return err && err.message ? err.message : 'Sign-in failed. Try again or continue as guest.';
  }
}

function setAuthBusy(busy) {
  if (authGoogleBtn) authGoogleBtn.disabled = busy || !firebaseReady;
  if (authSubmitBtn) authSubmitBtn.disabled = busy || !firebaseReady;
  if (authContinueBtn) authContinueBtn.disabled = busy;
  if (authSignoutBtn) authSignoutBtn.disabled = busy;
  if (tabSignIn) tabSignIn.disabled = busy;
  if (tabSignUp) tabSignUp.disabled = busy;
  // Guest entry remains available even when auth requests fail or Firebase cannot load
}

function setAuthMode(mode) {
  authMode = mode === 'signup' ? 'signup' : 'signin';
  const isSignUp = authMode === 'signup';
  if (tabSignIn) {
    tabSignIn.classList.toggle('is-active', !isSignUp);
    tabSignIn.setAttribute('aria-selected', String(!isSignUp));
  }
  if (tabSignUp) {
    tabSignUp.classList.toggle('is-active', isSignUp);
    tabSignUp.setAttribute('aria-selected', String(isSignUp));
  }
  if (authSubmitBtn) {
    authSubmitBtn.textContent = isSignUp ? 'CREATE ACCOUNT' : 'SIGN IN WITH EMAIL';
  }
  if (authPasswordInput) {
    authPasswordInput.autocomplete = isSignUp ? 'new-password' : 'current-password';
  }
  showError('');
}

function updateSignedInView(user) {
  if (!authSessionBanner || !authControlsPanel) return;
  if (user) {
    const label = user.email || user.displayName || 'INVESTIGATOR';
    if (authUserLabel) authUserLabel.textContent = label;
    authSessionBanner.hidden = false;
    authControlsPanel.hidden = true;
    showError('');
  } else {
    authSessionBanner.hidden = true;
    authControlsPanel.hidden = false;
  }
}

function enterLab() {
  if (isEntering || !gate) return;
  isEntering = true;

  if (driftRaf !== null) {
    window.cancelAnimationFrame(driftRaf);
    driftRaf = null;
  }

  if (passClearedSlot) {
    passClearedSlot.replaceChildren();
    const stamp = document.createElement('div');
    stamp.className = 'cleared-stamp';
    stamp.textContent = 'CLEARED';
    passClearedSlot.appendChild(stamp);
  }

  playTone(880, 0.2, 0.08);

  const reduced = prefersReducedMotion();
  const stampPauseMs = reduced ? 30 : 95;
  const swingDurationMs = reduced ? 100 : 360;

  const finishEntry = () => {
    gate.remove();
    const firstLabControl =
      document.getElementById('sample-btn') || document.getElementById('new-session-btn');
    if (firstLabControl && typeof firstLabControl.focus === 'function') {
      firstLabControl.focus();
    }
  };

  window.setTimeout(() => {
    if (appShell) {
      appShell.removeAttribute('inert');
    }
    gate.style.pointerEvents = 'none';

    if (typeof gate.animate === 'function') {
      const keyframes = reduced
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [
            { transform: 'perspective(1600px) rotateY(0deg)', opacity: 1 },
            { transform: 'perspective(1600px) rotateY(-88deg)', opacity: 0 },
          ];
      const anim = gate.animate(keyframes, {
        duration: swingDurationMs,
        easing: reduced ? 'linear' : 'cubic-bezier(0.22, 0.85, 0.25, 1)',
        fill: 'forwards',
      });
      anim.finished.then(finishEntry).catch(finishEntry);
    } else {
      gate.classList.add('is-swinging-open');
      window.setTimeout(finishEntry, swingDurationMs);
    }
  }, stampPauseMs);
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      window.setTimeout(() => reject(new Error('Firebase Auth request timed out.')), ms);
    }),
  ]);
}

async function initFirebaseAuth() {
  if (authGoogleBtn) authGoogleBtn.disabled = true;
  if (authSubmitBtn) authSubmitBtn.disabled = true;

  try {
    const configRes = await fetch('./firebase-applet-config.json', { cache: 'no-store' });
    if (!configRes.ok) {
      throw new Error(`Missing Firebase config (${configRes.status})`);
    }
    const config = await configRes.json();
    if (!config || !config.apiKey || !config.projectId) {
      throw new Error('Incomplete Firebase config.');
    }

    const [appMod, authMod] = await withTimeout(
      Promise.all([import(FIREBASE_APP_CDN), import(FIREBASE_AUTH_CDN)]),
      6500,
    );

    const existingApps = appMod.getApps();
    const app = existingApps.length ? existingApps[0] : appMod.initializeApp(config);
    firebaseAuth = authMod.getAuth(app);
    firebaseHelpers = authMod;
    firebaseReady = true;

    if (authGoogleBtn) authGoogleBtn.disabled = false;
    if (authSubmitBtn) authSubmitBtn.disabled = false;
    showOfflineNote('');

    authMod.onAuthStateChanged(firebaseAuth, (user) => {
      updateSignedInView(user);
    });
  } catch {
    firebaseReady = false;
    if (authGoogleBtn) authGoogleBtn.disabled = true;
    if (authSubmitBtn) authSubmitBtn.disabled = true;
    showOfflineNote(
      'Firebase Auth could not load (offline or blocked). You can still continue as guest below.',
    );
  }
}

function wireAuthEvents() {
  tabSignIn?.addEventListener('click', () => setAuthMode('signin'));
  tabSignUp?.addEventListener('click', () => setAuthMode('signup'));

  authGoogleBtn?.addEventListener('click', async () => {
    if (isAuthActionInFlight || isEntering) return;
    showError('');
    if (!navigator.onLine) {
      showError('No internet connection. Reconnect to use Google sign-in, or continue as guest.');
      return;
    }
    if (!firebaseReady || !firebaseAuth || !firebaseHelpers) {
      showError('Authentication service is unavailable right now. Continue as guest instead.');
      return;
    }

    isAuthActionInFlight = true;
    setAuthBusy(true);
    try {
      const provider = new firebaseHelpers.GoogleAuthProvider();
      await firebaseHelpers.signInWithPopup(firebaseAuth, provider);
      enterLab();
    } catch (err) {
      showError(mapAuthError(err));
    } finally {
      isAuthActionInFlight = false;
      setAuthBusy(false);
    }
  });

  authForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (isAuthActionInFlight || isEntering) return;
    showError('');

    if (!navigator.onLine) {
      showError('No internet connection. Reconnect to sign in, or continue as guest.');
      return;
    }
    if (!firebaseReady || !firebaseAuth || !firebaseHelpers) {
      showError('Authentication service is unavailable right now. Continue as guest instead.');
      return;
    }

    const email = (authEmailInput?.value || '').trim();
    const password = authPasswordInput?.value || '';

    if (!email || !email.includes('@')) {
      showError('Enter a valid email address.');
      authEmailInput?.focus();
      return;
    }
    if (password.length < 6) {
      showError('Password must be at least 6 characters.');
      authPasswordInput?.focus();
      return;
    }

    isAuthActionInFlight = true;
    setAuthBusy(true);
    try {
      if (authMode === 'signup') {
        await firebaseHelpers.createUserWithEmailAndPassword(firebaseAuth, email, password);
      } else {
        await firebaseHelpers.signInWithEmailAndPassword(firebaseAuth, email, password);
      }
      enterLab();
    } catch (err) {
      showError(mapAuthError(err));
    } finally {
      isAuthActionInFlight = false;
      setAuthBusy(false);
    }
  });

  authContinueBtn?.addEventListener('click', () => {
    if (isAuthActionInFlight || isEntering) return;
    enterLab();
  });

  authSignoutBtn?.addEventListener('click', async () => {
    if (isAuthActionInFlight || isEntering || !firebaseAuth || !firebaseHelpers) return;
    isAuthActionInFlight = true;
    setAuthBusy(true);
    try {
      await firebaseHelpers.signOut(firebaseAuth);
      updateSignedInView(null);
    } catch (err) {
      showError(mapAuthError(err));
    } finally {
      isAuthActionInFlight = false;
      setAuthBusy(false);
    }
  });

  authGuestBtn?.addEventListener('click', () => {
    if (isAuthActionInFlight || isEntering) return;
    showError('');
    enterLab();
  });

  window.addEventListener('offline', () => {
    showOfflineNote('You are offline. Google and email sign-in require internet; guest entry still works.');
  });

  window.addEventListener('online', () => {
    if (firebaseReady) {
      showOfflineNote('');
    }
  });
}

function initOnboarding() {
  if (!gate) return;

  buildPaperBackdrop();
  buildExhibitPaperRows();
  buildLensLayer();
  if (document.fonts && typeof document.fonts.ready?.then === 'function') {
    document.fonts.ready.then(() => {
      if (prefersReducedMotion()) {
        parkLensOnSabotage();
      }
    });
  }
  wireLensPointer();
  startLensLoop();
  wireAuthEvents();
  setAuthMode('signin');
  if (window.location.hash && window.location.hash.startsWith('#case=')) {
    showOfflineNote('Shared case link detected — sign in or continue as guest to inspect.');
  }
  initFirebaseAuth();
}

initOnboarding();
