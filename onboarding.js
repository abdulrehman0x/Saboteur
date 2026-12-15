// Onboarding Gate — Crime Scene Magnifying Lens & Firebase Auth Access Pass

const FIREBASE_APP_CDN = 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
const FIREBASE_AUTH_CDN = 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';

const AMBIENT_COLUMNS = [
  [
    { ln: '01', text: 'CASE_FILE = "SB-1974-09"', cls: 'tok-cmt' },
    { ln: '02', text: 'def audit_bounds(samples):', cls: 'tok-kw', kwPrefix: 'def ' },
    { ln: '03', text: '    # scan arithmetic & boundary ops', cls: 'tok-cmt' },
    { ln: '04', text: '    flagged = []', cls: '' },
    { ln: '05', text: '    for idx, val in enumerate(samples):', cls: 'tok-kw' },
    { ln: '06', text: '        if val < 0 or val > 100:', cls: 'tok-kw' },
    { ln: '07', text: '            flagged.append((idx, val))', cls: '' },
    { ln: '08', text: '    return flagged', cls: 'tok-kw' },
    { ln: '09', text: '', cls: '' },
    { ln: '10', text: 'def discount(price, rate):', cls: 'tok-kw' },
    { ln: '11', text: '    if rate <= 0 or rate > 1:  # <-- TAMPERED', cls: 'tok-tampered' },
    { ln: '12', text: '        return None', cls: 'tok-kw' },
    { ln: '13', text: '    return price * (1 - rate)', cls: 'tok-kw' },
  ],
  [
    { ln: '25', text: '# LAB RUN: PYODIDE SANDBOXED WORKER', cls: 'tok-cmt' },
    { ln: '26', text: 'def slice_window(seq, start, end):', cls: 'tok-kw' },
    { ln: '27', text: '    if start < 0:', cls: 'tok-kw' },
    { ln: '28', text: '        start = 0', cls: '' },
    { ln: '29', text: '    if end > len(seq):', cls: 'tok-kw' },
    { ln: '30', text: '        end = len(seq)', cls: '' },
    { ln: '31', text: '    return seq[start:end]', cls: 'tok-kw' },
    { ln: '32', text: '', cls: '' },
    { ln: '33', text: '# WITNESS NOTE: BOUNDARY DRIFT AT 0', cls: 'tok-witness' },
    { ln: '34', text: 'print(discount(80, 0)) # expected 80.0, got None', cls: 'tok-str' },
  ],
  [
    { ln: '49', text: 'def normalize_score(raw, max_pts):', cls: 'tok-kw' },
    { ln: '50', text: '    if max_pts <= 0:', cls: 'tok-kw' },
    { ln: '51', text: '        return None', cls: 'tok-kw' },
    { ln: '52', text: '    return round(raw / max_pts, 4)', cls: 'tok-kw' },
    { ln: '53', text: '', cls: '' },
    { ln: '54', text: '# DOSSIER: DECLASSIFIED 1974', cls: 'tok-cmt' },
    { ln: '55', text: '# STATUS: TAMPERING SUSPECTED', cls: 'tok-cmt' },
    { ln: '56', text: '# RUNNER: ISOLATED WORKER', cls: 'tok-cmt' },
  ],
];

const SUSPECT_LINES = [
  {
    ln: '01',
    tokens: [
      { text: 'def ', cls: 'tok-kw' },
      { text: 'discount(price, rate):', cls: '' },
    ],
    raw: 'def discount(price, rate):',
    note: '',
    sabotaged: false,
  },
  {
    ln: '02',
    tokens: [{ text: '    # expected: 0.0 <= rate <= 1.0 is valid', cls: 'tok-cmt' }],
    raw: '    # expected: 0.0 <= rate <= 1.0 is valid',
    note: '',
    sabotaged: false,
  },
  {
    ln: '03',
    tokens: [
      { text: '    ', cls: '' },
      { text: 'if', cls: 'tok-kw' },
      { text: ' rate <= 0 ', cls: '' },
      { text: 'or', cls: 'tok-kw' },
      { text: ' rate > 1:', cls: '' },
    ],
    raw: '    if rate <= 0 or rate > 1:',
    note: 'INSPECT LINE',
    sabotaged: true,
  },
  {
    ln: '04',
    tokens: [
      { text: '        ', cls: '' },
      { text: 'return', cls: 'tok-kw' },
      { text: ' ', cls: '' },
      { text: 'None', cls: 'tok-kw' },
    ],
    raw: '        return None',
    note: '',
    sabotaged: false,
  },
  {
    ln: '05',
    tokens: [
      { text: '    ', cls: '' },
      { text: 'return', cls: 'tok-kw' },
      { text: ' price * (1 - rate)', cls: '' },
    ],
    raw: '    return price * (1 - rate)',
    note: '',
    sabotaged: false,
  },
  {
    ln: '06',
    tokens: [
      { text: 'print(discount(80, 0)) ', cls: '' },
      { text: '# expected 80.0, got None', cls: 'tok-cmt' },
    ],
    raw: 'print(discount(80, 0)) # expected 80.0, got None',
    note: '',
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
const caseStatusChip = document.getElementById('case-status-chip');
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
let lensCaseChip = null;
let lensExhibitBadge = null;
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
    setLensPositionPx(rect.width * 0.34 || 420, rect.height * 0.56 || 420);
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
      } else if (!highlighted && entry.cls === 'tok-tampered') {
        txt.textContent = entry.text.replace('  # <-- TAMPERED', '');
        row.append(ln, txt);
        col.appendChild(row);
        return;
      } else if (!highlighted && entry.cls === 'tok-str') {
        txt.textContent = 'print(discount(80, 0))';
        row.append(ln, txt);
        col.appendChild(row);
        return;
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

function createCodeRowContent(line, { forLens = false } = {}) {
  const left = document.createElement('span');
  left.className = 'scene-code-left';

  const ln = document.createElement('span');
  ln.className = 'scene-ln';
  ln.textContent = line.ln;

  const code = document.createElement('span');
  code.className = 'scene-code-text';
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

  left.append(ln, code);

  if (line.sabotaged) {
    const badge = document.createElement('span');
    badge.className = 'exhibit-badge';
    if (!forLens) {
      badge.id = 'exhibit-badge';
    } else {
      lensExhibitBadge = badge;
    }
    badge.textContent = line.note || 'INSPECT LINE';
    return [left, badge];
  }

  return [left];
}

function buildExhibitPaperRows() {
  if (!exhibitPaperRows) return;
  const rows = SUSPECT_LINES.map((line) => {
    if (line.sabotaged) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'sabotaged-line-btn';
      btn.className = 'crime-line-hit scene-code-row is-sabotaged-target';
      btn.dataset.ln = line.ln;
      btn.dataset.sabotaged = 'true';
      btn.setAttribute('aria-label', `Inspect line ${line.ln}: ${line.raw.trim()}`);
      btn.append(...createCodeRowContent(line, { forLens: false }));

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
    }

    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'crime-line-hit scene-code-row';
    row.dataset.ln = line.ln;
    row.dataset.sabotaged = 'false';
    row.setAttribute('aria-label', `Inspect line ${line.ln}: ${line.raw.trim()}`);
    row.append(...createCodeRowContent(line, { forLens: false }));
    row.addEventListener('focus', () => {
      pointerActive = true;
      lastPointerTime = performance.now();
      focusLensOnElement(row);
    });
    row.addEventListener('click', () => handleLineInspect(line, row));
    return row;
  });

  exhibitPaperRows.replaceChildren(...rows);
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

  const folderMirror = document.createElement('div');
  folderMirror.className = 'folder-block';

  const tabMirror = document.createElement('div');
  tabMirror.className = 'folder-tab folder-tab--lens';
  const dotMirror = document.createElement('span');
  dotMirror.className = 'folder-tab-dot';
  const tabLabel = document.createElement('span');
  tabLabel.textContent = 'FOLDER SB-1974-09';
  tabMirror.append(dotMirror, tabLabel);

  const heroMirror = document.createElement('article');
  heroMirror.className = 'onboarding-hero onboarding-hero--lens';

  const heroHead = document.createElement('div');
  heroHead.className = 'onboarding-hero-head';

  const kicker = document.createElement('span');
  kicker.className = 'onboarding-kicker';
  kicker.textContent = 'EVIDENCE FILE // SABOTEUR LAB';

  const chipMirror = document.createElement('span');
  chipMirror.className = 'case-status-chip';
  chipMirror.dataset.state = 'suspect';
  chipMirror.textContent = 'TAMPERING SUSPECTED';
  lensCaseChip = chipMirror;

  heroHead.append(kicker, chipMirror);

  const headline = document.createElement('h2');
  headline.className = 'onboarding-headline';
  headline.textContent = 'Someone tampered with your code.';

  const sub = document.createElement('p');
  sub.className = 'onboarding-sub';
  sub.textContent = 'Find the sabotaged line. Fix it. Verify clean.';

  const clueBar = document.createElement('div');
  clueBar.className = 'onboarding-clue-bar';
  const clueMirror = document.createElement('p');
  clueMirror.className = 'crime-clue-status';
  clueMirror.textContent =
    clueStatus?.textContent?.trim() ||
    'SWEEP MAGNIFIER OVER THE CODE · CLICK OR TAB TO THE SABOTAGED LINE';
  lensClueStatus = clueMirror;
  clueBar.appendChild(clueMirror);

  heroMirror.append(heroHead, headline, sub, clueBar);
  folderMirror.append(tabMirror, heroMirror);

  const suspectBox = document.createElement('article');
  suspectBox.className = 'scene-suspect-box scene-suspect-box--lens';

  const suspectHeader = document.createElement('header');
  suspectHeader.className = 'scene-suspect-header';
  const headerText = document.createElement('span');
  headerText.textContent = 'EXHIBIT A // SRC / USER_FUNCTION.PY — INSPECT BOUNDARY LOGIC';
  const linesPill = document.createElement('span');
  linesPill.className = 'exhibit-lines-pill';
  linesPill.textContent = '6 LINES';
  suspectHeader.append(headerText, linesPill);

  const suspectRows = document.createElement('div');
  suspectRows.className = 'scene-suspect-rows';

  SUSPECT_LINES.forEach((line) => {
    const row = document.createElement('div');
    row.className = 'scene-code-row';
    row.dataset.ln = line.ln;
    if (line.sabotaged) {
      row.classList.add('is-sabotaged-line');
    }
    row.append(...createCodeRowContent(line, { forLens: true }));
    suspectRows.appendChild(row);
  });

  suspectBox.append(suspectHeader, suspectRows);
  leftMirror.append(folderMirror, suspectBox);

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

  playTone(880, 0.2, 0.08);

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
    });

    for (const badge of [document.getElementById('exhibit-badge'), lensExhibitBadge]) {
      if (!badge) continue;
      badge.textContent = 'VERIFIED BUG';
      badge.dataset.state = 'verified';
      badge.classList.remove('animate-stamp-slam');
      void badge.offsetWidth;
      badge.classList.add('animate-stamp-slam');
    }

    for (const chip of [caseStatusChip, lensCaseChip]) {
      if (!chip) continue;
      chip.textContent = 'BUG FOUND · READY';
      chip.dataset.state = 'verified';
      chip.classList.remove('animate-stamp-slam');
      void chip.offsetWidth;
      chip.classList.add('animate-stamp-slam');
    }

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
      6500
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
      'Firebase Auth could not load (offline or blocked). You can still continue as guest below.'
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
