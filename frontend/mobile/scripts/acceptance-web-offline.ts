/// <reference types="node" />
// Browser acceptance check for the web build (Windows): real Chrome, real app, real backend, a fake
// microphone fed with Windows text-to-speech. No part of the app is stubbed; Chrome is only driven and
// observed over the DevTools protocol (raw CDP on Node's global WebSocket, no extra dependencies).
//
//   A  No audio leaves the device: ~25 s of monitoring with speech on the mic. Every request / WebSocket
//      frame of the page, its workers and iframes is recorded; none may carry audio, only the expected
//      hosts may be contacted, and every /api/detection/evaluate body must be JSON with the expected keys.
//   B  Offline code word: Chrome goes offline (Network.emulateNetworkConditions, same as DevTools
//      "Offline"), the mic says the code word, the local countdown must appear without "Send now";
//      back online the server must hold a pending alert (then cancelled with "I'm OK").
//   C  Offline code word then cancel word: the countdown must go away and the server must get no alert.
//
// Prerequisites
//   - Postgres + Redis from docker-compose running (repo root: docker compose up -d).
//   - User backend, from the repo root (a dedicated queue stream keeps test alerts out of the admin feed):
//       SMS_DRY_RUN=true LIAISON_ENABLED=false REVIEW_ENABLED=false ALERT_RECOVERY_ON_STARTUP=false \
//       ALERT_QUEUE_STREAM=silentsignal:acceptance:web-offline CORS_ORIGINS=http://localhost:8099 \
//         .venv/Scripts/python -m uvicorn user_backend.main:app --host 127.0.0.1 --port 8000
//   - Expo web, from frontend/mobile, with the Vosk model fetched (npm run fetch-model):
//       npx expo start --web --port 8099
//     (served from localhost the app always calls http://localhost:8000 — see src/config.ts)
//   - Google Chrome (CHROME_PATH to override) and Windows System.Speech (built in).
// Run (from frontend/mobile):
//   npx tsx scripts/acceptance-web-offline.ts
// Env: ACCEPT_API_URL, ACCEPT_APP_URL, ACCEPT_OUT_DIR (evidence: logs, network JSON, screenshots),
//   ACCEPT_CDP_PORT, ACCEPT_PHASES (default A,B,C), ACCEPT_HEADED=1 (visible window).
// The Chrome profile in ACCEPT_OUT_DIR is reused so the Vosk model stays cached in IndexedDB; the first
// run downloads it (~40 MB from the dev server) during phase A. Exit code 1 if any check fails.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomInt, randomUUID } from 'node:crypto';
import { createWriteStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const API = (process.env.ACCEPT_API_URL || 'http://localhost:8000').replace(/\/+$/, '');
const APP = (process.env.ACCEPT_APP_URL || 'http://localhost:8099').replace(/\/+$/, '');
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = process.env.ACCEPT_OUT_DIR || join(tmpdir(), 'silentsignal-acceptance');
const CDP_PORT = Number(process.env.ACCEPT_CDP_PORT || 9333);
const HEADED = process.env.ACCEPT_HEADED === '1';
const PHASES = (process.env.ACCEPT_PHASES || 'A,B,C').split(',').map((p) => p.trim().toUpperCase());

const CODEWORD = 'purple elephant';
const CANCELWORD = 'all clear now';
const PASSWORD = 'acceptance-password-123';
const MONITOR_MS = 25_000;
const EVALUATE_KEYS = ['amplitude_db', 'frame_ms', 'silence_seconds', 'f0_hz', 'ambient_floor_db', 'transcript', 'location_lat', 'location_lng'];
/** Remote hosts the UI may load (Safe Havens map: Leaflet from unpkg, OpenStreetMap tiles; web fonts). */
const ALLOWED_REMOTE = ['unpkg.com', 'tile.openstreetmap.org', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const GEO = { latitude: 42.3398, longitude: -71.0892, accuracy: 25 };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const T0 = Date.now();
const log = (...a: unknown[]) => console.log(`[${((Date.now() - T0) / 1000).toFixed(1).padStart(6)}s]`, ...a);

// ─── results ─────────────────────────────────────────────────────────────────────────────────────
const results: { phase: string; name: string; pass: boolean; detail: string }[] = [];
function check(phase: string, name: string, pass: boolean, detail = '') {
  results.push({ phase, name, pass, detail });
  log(`${pass ? 'PASS' : 'FAIL'} [${phase}] ${name}${detail ? ` — ${detail}` : ''}`);
  return pass;
}

// ─── fake-mic audio: Windows TTS segments placed on a timeline ───────────────────────────────────
const RATE = 48_000;
type Pcm = Int16Array;

function readWav(path: string): Pcm {
  const b = readFileSync(path);
  let off = 12;
  let fmt: { ch: number; rate: number; bits: number } | null = null;
  while (off + 8 <= b.length) {
    const id = b.toString('ascii', off, off + 4);
    const size = b.readUInt32LE(off + 4);
    const body = b.subarray(off + 8, off + 8 + size);
    if (id === 'fmt ') fmt = { ch: body.readUInt16LE(2), rate: body.readUInt32LE(4), bits: body.readUInt16LE(14) };
    if (id === 'data') {
      if (!fmt || fmt.ch !== 1 || fmt.rate !== RATE || fmt.bits !== 16) throw new Error(`${path}: expected 48 kHz mono 16-bit`);
      const out = new Int16Array(body.length >> 1);
      for (let i = 0; i < out.length; i++) out[i] = body.readInt16LE(2 * i);
      return out;
    }
    off += 8 + size + (size & 1);
  }
  throw new Error(`${path}: no data chunk`);
}

function writeWav(path: string, samples: Pcm) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(36 + samples.length * 2, 4);
  h.write('WAVEfmt ', 8, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'ascii');
  h.writeUInt32LE(samples.length * 2, 40);
  writeFileSync(path, Buffer.concat([h, Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)]));
}

/** Seconds from segment start to the first / last audible sample. */
function speechSpan(p: Pcm): { onset: number; end: number } {
  let first = -1;
  let last = -1;
  for (let i = 0; i < p.length; i++) {
    if (Math.abs(p[i]) > 300) {
      if (first < 0) first = i;
      last = i;
    }
  }
  return { onset: Math.max(0, first) / RATE, end: Math.max(0, last) / RATE };
}

function synthesize(dir: string, phrases: Record<string, string>): Record<string, Pcm> {
  const jobs = Object.entries(phrases).map(([key, text]) => ({ key, text, path: join(dir, `tts-${key}.wav`) }));
  const jobsFile = join(dir, 'tts-jobs.json');
  writeFileSync(jobsFile, JSON.stringify(jobs));
  const ps = [
    'Add-Type -AssemblyName System.Speech',
    '$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)',
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
    `foreach ($j in (Get-Content -Raw -LiteralPath '${jobsFile}' | ConvertFrom-Json)) { $s.SetOutputToWaveFile($j.path, $fmt); $s.Speak($j.text) }`,
    '$s.SetOutputToNull()',
    '$s.Dispose()',
  ].join('; ');
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'inherit' });
  return Object.fromEntries(jobs.map((j) => [j.key, readWav(j.path)]));
}

type Mark = { label: string; onset: number; end: number };
/** Places segments at absolute times (s) in silence; returns the file and where the speech lands. */
function compose(path: string, totalSeconds: number, parts: [number, string, Pcm][]): Mark[] {
  const out = new Int16Array(Math.round(totalSeconds * RATE));
  const marks: Mark[] = [];
  for (const [at, label, seg] of parts) {
    const start = Math.round(at * RATE);
    if (start + seg.length > out.length) throw new Error(`${label} at ${at}s runs past ${totalSeconds}s`);
    out.set(seg, start);
    const span = speechSpan(seg);
    marks.push({ label, onset: at + span.onset, end: at + span.end });
  }
  writeWav(path, out);
  return marks;
}

// ─── REST (the harness's own token; the app logs in through its UI) ──────────────────────────────
async function rest<T = any>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}

/** NANP 555-0100..0199 is reserved for fiction, so this never reaches a real phone. */
function fictionalPhone() {
  return `+1${201 + randomInt(789)}55501${String(randomInt(100)).padStart(2, '0')}`;
}

// ─── CDP ─────────────────────────────────────────────────────────────────────────────────────────
type CdpMessage = { id?: number; method?: string; params?: any; result?: any; error?: { message: string }; sessionId?: string };

class Cdp {
  private seq = 0;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; method: string }>();
  private handlers: ((m: CdpMessage) => void)[] = [];

  private constructor(private ws: WebSocket) {
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(String(e.data)) as CdpMessage;
      if (m.id !== undefined) {
        const p = this.pending.get(m.id);
        if (!p) return;
        this.pending.delete(m.id);
        if (m.error) p.reject(new Error(`${p.method}: ${m.error.message}`));
        else p.resolve(m.result);
      } else {
        for (const h of this.handlers) h(m);
      }
    });
    ws.addEventListener('close', () => {
      for (const p of this.pending.values()) p.reject(new Error(`${p.method}: CDP connection closed`));
      this.pending.clear();
    });
  }

  static async connect(url: string): Promise<Cdp> {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', () => reject(new Error(`cannot connect to ${url}`)), { once: true });
    });
    return new Cdp(ws);
  }

  send<T = any>(method: string, params: object = {}, sessionId?: string): Promise<T> {
    const id = ++this.seq;
    this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise<T>((resolve, reject) => this.pending.set(id, { resolve, reject, method }));
  }

  on(handler: (m: CdpMessage) => void) {
    this.handlers.push(handler);
  }

  close() {
    this.ws.close();
  }
}

interface Req {
  sessionId: string;
  target: string; // page / worker / iframe
  requestId: string;
  url: string;
  method: string;
  type: string;
  contentType: string;
  body: string | null; // request body as text (null = none)
  bodyBinary: boolean;
  bodyBytes: number;
  wall: number; // epoch ms
  status?: number;
  mimeType?: string;
  failed?: string;
  responseText?: string;
}

interface WsInfo { url: string; target: string; framesSent: number; bytesSent: number; binaryFramesSent: number }

class Browser {
  requests: Req[] = [];
  sockets = new Map<string, WsInfo>();
  consoleLines: string[] = [];
  private sessions = new Map<string, string>(); // sessionId -> target type
  private offline = false;
  page = '';

  private constructor(readonly label: string, private proc: ChildProcess, private cdp: Cdp) {}

  static async launch(label: string, wav: string, loop: boolean): Promise<Browser> {
    const args = [
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${join(OUT, 'chrome-profile')}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${wav}${loop ? '' : '%noloop'}`,
      '--autoplay-policy=no-user-gesture-required',
      // keep the app's 100 ms metering timer at full rate even if the window is hidden
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--window-size=430,1000',
      // Chrome's own background traffic (updates, sync, ...) is not the app's; keep it out of the NetLog
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--no-pings',
      '--disable-domain-reliability',
      // browser-wide record of every request, including early iframe/worker requests CDP can miss
      `--log-net-log=${join(OUT, `netlog-${label}.json`)}`,
      '--net-log-capture-mode=Default',
      ...(HEADED ? [] : ['--headless=new']),
      'about:blank',
    ];
    const proc = spawn(CHROME, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    proc.stderr?.pipe(createWriteStream(join(OUT, `chrome-${label}.log`)));
    let wsUrl = '';
    for (let i = 0; i < 100 && !wsUrl; i++) {
      try {
        wsUrl = (await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).json()).webSocketDebuggerUrl;
      } catch {
        await sleep(200);
      }
    }
    if (!wsUrl) throw new Error(`Chrome did not open the DevTools port ${CDP_PORT} (is another Chrome using it?)`);
    const b = new Browser(label, proc, await Cdp.connect(wsUrl));
    await b.attach();
    return b;
  }

  send<T = any>(method: string, params: object = {}, sessionId = this.page): Promise<T> {
    return this.cdp.send<T>(method, params, sessionId);
  }

  private async attach() {
    this.cdp.on((m) => this.onEvent(m));
    const page = await waitFor('the first tab', 10_000, async () =>
      (await this.cdp.send('Target.getTargets')).targetInfos.find((t: any) => t.type === 'page'),
    );
    const { sessionId } = await this.cdp.send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
    this.page = sessionId;
    this.sessions.set(sessionId, 'page');
    await this.cdp.send('Browser.grantPermissions', { origin: APP, permissions: ['audioCapture', 'geolocation'] });
    await this.send('Network.enable');
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Log.enable');
    await this.send('Emulation.setGeolocationOverride', GEO);
    // workers (the Vosk recognizer) and iframes (the map) get their own sessions: record their traffic too
    await this.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
    await this.send('Page.navigate', { url: APP });
  }

  private async onChildAttached(sessionId: string, type: string, url: string) {
    this.sessions.set(sessionId, type);
    this.consoleLines.push(`${new Date().toISOString()} [target] attached ${type} ${url}`);
    const quiet = (p: Promise<unknown>) => p.catch(() => {});
    await quiet(this.send('Network.enable', {}, sessionId));
    await quiet(this.send('Runtime.enable', {}, sessionId));
    if (this.offline) await quiet(this.send('Network.emulateNetworkConditions', offlineParams(true), sessionId));
    await quiet(this.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sessionId));
    await quiet(this.send('Runtime.runIfWaitingForDebugger', {}, sessionId));
  }

  private onEvent(m: CdpMessage) {
    const p = m.params ?? {};
    const sid = m.sessionId ?? '';
    const target = this.sessions.get(sid) ?? 'browser';
    const find = () => {
      for (let i = this.requests.length - 1; i >= 0; i--) {
        const r = this.requests[i];
        if (r.sessionId === sid && r.requestId === p.requestId) return r;
      }
      return undefined;
    };
    switch (m.method) {
      case 'Target.attachedToTarget':
        void this.onChildAttached(p.sessionId, p.targetInfo.type, p.targetInfo.url);
        break;
      case 'Network.requestWillBeSent': {
        const rq = p.request;
        const headers = Object.fromEntries(Object.entries(rq.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
        let body: string | null = null;
        let bodyBinary = false;
        let bodyBytes = 0;
        if (typeof rq.postData === 'string') {
          body = rq.postData as string;
          bodyBytes = Buffer.byteLength(body);
        } else if (Array.isArray(rq.postDataEntries) && rq.postDataEntries.length) {
          const buf = Buffer.concat(rq.postDataEntries.map((e: { bytes?: string }) => Buffer.from(e.bytes ?? '', 'base64')));
          bodyBytes = buf.length;
          body = buf.toString('utf8');
          bodyBinary = !Buffer.from(body, 'utf8').equals(buf);
        }
        const req: Req = {
          sessionId: sid,
          target,
          requestId: p.requestId,
          url: rq.url,
          method: rq.method,
          type: p.type ?? '',
          contentType: headers['content-type'] ?? '',
          body,
          bodyBinary,
          bodyBytes,
          wall: (p.wallTime ?? Date.now() / 1000) * 1000,
        };
        this.requests.push(req);
        if (rq.hasPostData && body === null) {
          this.send<{ postData: string }>('Network.getRequestPostData', { requestId: p.requestId }, sid)
            .then((r) => {
              req.body = r.postData;
              req.bodyBytes = Buffer.byteLength(r.postData);
            })
            .catch(() => (req.body = '<unavailable>'));
        }
        break;
      }
      case 'Network.responseReceived': {
        const r = find();
        if (r) {
          r.status = p.response.status;
          r.mimeType = p.response.mimeType;
        }
        break;
      }
      case 'Network.loadingFinished': {
        const r = find();
        if (r && r.url.endsWith('/api/detection/evaluate') && r.method === 'POST') {
          this.send<{ body: string }>('Network.getResponseBody', { requestId: p.requestId }, sid)
            .then((res) => (r.responseText = res.body))
            .catch(() => {});
        }
        break;
      }
      case 'Network.loadingFailed': {
        const r = find();
        if (r) r.failed = p.errorText || 'failed';
        break;
      }
      case 'Network.webSocketCreated':
        this.sockets.set(`${sid}:${p.requestId}`, { url: p.url, target, framesSent: 0, bytesSent: 0, binaryFramesSent: 0 });
        break;
      case 'Network.webSocketFrameSent': {
        const s = this.sockets.get(`${sid}:${p.requestId}`);
        if (s) {
          s.framesSent++;
          s.bytesSent += (p.response?.payloadData ?? '').length;
          if (p.response?.opcode === 2) s.binaryFramesSent++;
        }
        break;
      }
      case 'Runtime.consoleAPICalled':
        this.consoleLines.push(
          `${new Date().toISOString()} [${target}] console.${p.type}: ${(p.args ?? [])
            .map((a: any) => (a.value !== undefined ? String(a.value) : a.description ?? a.type))
            .join(' ')}`,
        );
        break;
      case 'Runtime.exceptionThrown':
        this.consoleLines.push(
          `${new Date().toISOString()} [${target}] exception: ${p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text}`,
        );
        break;
      case 'Log.entryAdded':
        this.consoleLines.push(`${new Date().toISOString()} [${target}] log.${p.entry.level}: ${p.entry.text} ${p.entry.url ?? ''}`);
        break;
    }
  }

  async setOffline(offline: boolean) {
    this.offline = offline;
    await this.send('Network.emulateNetworkConditions', offlineParams(offline)); // the page must accept it
    for (const [sid, type] of this.sessions) {
      if (type !== 'page') await this.send('Network.emulateNetworkConditions', offlineParams(offline), sid).catch(() => {});
    }
    this.consoleLines.push(`${new Date().toISOString()} [harness] network ${offline ? 'OFFLINE' : 'ONLINE'}`);
  }

  async evaluate<T = any>(expression: string): Promise<T> {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(`page eval failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result.value as T;
  }

  text(): Promise<string> {
    return this.evaluate<string>('document.body ? document.body.innerText : ""').catch(() => '');
  }

  /** A visible element with this exact aria-label (react-native-web maps accessibilityLabel to it). */
  hasLabel(label: string): Promise<boolean> {
    return this.evaluate<boolean>(
      `[...document.querySelectorAll('[aria-label]')].some((e) => e.getAttribute('aria-label') === ${JSON.stringify(label)} && e.getClientRects().length > 0)`,
    ).catch(() => false);
  }

  private async mouseClick(point: { x: number; y: number } | null, what: string) {
    if (!point) throw new Error(`nothing to click: ${what}`);
    const base = { x: point.x, y: point.y, button: 'left', clickCount: 1 };
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...base });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base });
  }

  /** Real mouse click in the middle of the element with this aria-label. */
  async click(label: string) {
    const point = await this.evaluate<{ x: number; y: number } | null>(`(() => {
      const el = [...document.querySelectorAll('[aria-label]')].find((e) => e.getAttribute('aria-label') === ${JSON.stringify(label)} && e.getClientRects().length > 0);
      if (!el) return null;
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await this.mouseClick(point, `[aria-label="${label}"]`);
  }

  /** Clicks the input that follows the field label, then types like a keyboard would. */
  async type(fieldLabel: string, text: string) {
    const point = await this.evaluate<{ x: number; y: number } | null>(`(() => {
      const label = [...document.querySelectorAll('body *')].find((e) => e.childElementCount === 0 && e.textContent.trim() === ${JSON.stringify(fieldLabel)});
      if (!label) return null;
      const input = [...document.querySelectorAll('input, textarea')].find((i) => label.compareDocumentPosition(i) & Node.DOCUMENT_POSITION_FOLLOWING);
      if (!input) return null;
      input.scrollIntoView({ block: 'center' });
      const r = input.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await this.mouseClick(point, `input after "${fieldLabel}"`);
    await this.send('Input.insertText', { text });
  }

  /** Viewport screenshot; `showText` first scrolls the element with that text into view. */
  async screenshot(name: string, showText?: string): Promise<string> {
    if (showText) {
      await this.evaluate(`(() => {
        const el = [...document.querySelectorAll('body *')].find((e) => e.childElementCount === 0 && e.textContent.trim() === ${JSON.stringify(showText)});
        el?.scrollIntoView({ block: 'start' });
      })()`);
      await sleep(300);
    }
    const { data } = await this.send<{ data: string }>('Page.captureScreenshot', { format: 'png' });
    const path = join(OUT, name);
    writeFileSync(path, Buffer.from(data, 'base64'));
    return path;
  }

  evaluates(): Req[] {
    return this.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/api/detection/evaluate'));
  }

  save() {
    writeFileSync(join(OUT, `network-${this.label}.json`), JSON.stringify({ requests: this.requests, sockets: [...this.sockets.values()] }, null, 1));
    writeFileSync(join(OUT, `console-${this.label}.log`), this.consoleLines.join('\n') + '\n');
  }

  async close() {
    this.save();
    const exited = new Promise<void>((r) => (this.proc.exitCode !== null ? r() : this.proc.once('exit', () => r())));
    await this.cdp.send('Browser.close').catch(() => {});
    this.cdp.close();
    await Promise.race([exited, sleep(5000)]);
    if (this.proc.exitCode === null && this.proc.pid) {
      try {
        execFileSync('taskkill', ['/PID', String(this.proc.pid), '/T', '/F'], { stdio: 'ignore' });
      } catch {
        // already gone
      }
    }
  }
}

function offlineParams(offline: boolean) {
  return { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 };
}

async function waitFor<T>(what: string, timeoutMs: number, probe: () => Promise<T | null | undefined | false> | T | null | undefined | false, everyMs = 100): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = await probe();
    if (v) return v as T;
    if (Date.now() > deadline) throw new Error(`timed out after ${(timeoutMs / 1000).toFixed(0)}s waiting for ${what}`);
    await sleep(everyMs);
  }
}

// ─── app steps ───────────────────────────────────────────────────────────────────────────────────
async function logIn(b: Browser, email: string) {
  await waitFor('the intro screen', 240_000, () => b.hasLabel('I have an account · Log in'), 500); // first bundle can be slow
  await b.click('I have an account · Log in');
  await waitFor('the login screen', 10_000, async () => (await b.text()).includes('Welcome back'));
  await b.type('Email', email);
  await b.type('Password', PASSWORD);
  await b.click('Log in');
  await waitFor('the session screen', 20_000, () => b.hasLabel('Start walk'));
}

async function startWalk(b: Browser): Promise<number> {
  await b.click('Start walk');
  await waitFor('the walk to start', 20_000, () => b.hasLabel('End walk'));
  return Date.now();
}

async function endWalk(b: Browser) {
  if (!(await b.hasLabel('End walk'))) return;
  await b.click('End walk');
  await waitFor('the walk to end', 15_000, () => b.hasLabel('Start walk')).catch((e) => log(String(e)));
}

function json(r: Req): any {
  try {
    return r.body ? JSON.parse(r.body) : null;
  } catch {
    return null;
  }
}
const response = (r: Req): any => {
  try {
    return r.responseText ? JSON.parse(r.responseText) : null;
  } catch {
    return null;
  }
};
const said = (phrase: string, text: string | undefined) => (text ?? '').toLowerCase().includes(phrase);

/** Offline card = CheckInCard with "I'm OK" and no "Send now". */
async function countdownState(b: Browser) {
  const [text, ok, sendNow] = await Promise.all([b.text(), b.hasLabel("I'm OK"), b.hasLabel('Send now')]);
  return { card: ok && text.includes('Everything okay?'), sendNow: sendNow || text.includes('Send now'), text };
}

/** Aligns the audio file's clock with wall time from the first evaluate: its envelope holds every frame since start. */
function audioStartWall(b: Browser): number | null {
  const first = b.evaluates().find((r) => Array.isArray(json(r)?.amplitude_db));
  if (!first) return null;
  const body = json(first);
  return first.wall - body.amplitude_db.length * body.frame_ms;
}

/** Waits for Vosk to transcribe the warm-up phrase (model loaded, PCM flowing), then goes offline before `beforeAudioS`. */
async function goOfflineBeforeCodeword(phase: string, b: Browser, marks: Mark[]) {
  const code = marks.find((m) => m.label === 'codeword')!;
  const warm = await waitFor('Vosk to transcribe the warm-up phrase', 60_000, () =>
    b.evaluates().find((r) => /testing|one two three/.test(json(r)?.transcript ?? '')),
  );
  const audio0 = audioStartWall(b)!;
  const warmAt = (warm.wall - audio0) / 1000;
  log(`[${phase}] warm-up phrase in evaluate at audio t=${warmAt.toFixed(1)}s: "${json(warm).transcript}"`);
  const margin = audio0 + code.onset * 1000 - Date.now();
  if (!check(phase, 'went offline before the code word was spoken', margin > 1500, `${(margin / 1000).toFixed(1)}s to spare`)) {
    throw new Error('the model loaded too late for this audio timeline (rerun: it is cached after the first load)');
  }
  await b.setOffline(true);
  const offAt = Date.now();
  log(`[${phase}] OFFLINE at audio t=${((offAt - audio0) / 1000).toFixed(1)}s; code word at t=${code.onset.toFixed(1)}–${code.end.toFixed(1)}s`);
  return { audio0, offAt, code };
}

// ─── phases ──────────────────────────────────────────────────────────────────────────────────────
function audit(phase: string, b: Browser, from: number, to: number) {
  const isLocal = (u: URL) => LOCAL_HOSTS.includes(u.hostname) || LOCAL_HOSTS.includes(`[${u.hostname}]`);
  const hostOf = (url: string) => {
    try {
      const u = new URL(url);
      return u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'ws:' || u.protocol === 'wss:' ? u.host : u.protocol;
    } catch {
      return url.slice(0, 20);
    }
  };
  const byHost = new Map<string, { count: number; up: number; types: Set<string>; targets: Set<string> }>();
  for (const r of b.requests) {
    const h = hostOf(r.url);
    const e = byHost.get(h) ?? { count: 0, up: 0, types: new Set(), targets: new Set() };
    e.count++;
    e.up += r.bodyBytes;
    e.types.add(r.type || '?');
    e.targets.add(r.target);
    byHost.set(h, e);
  }
  log(`[${phase}] all requests this launch (${b.requests.length}):`);
  for (const [h, e] of byHost) log(`    ${h.padEnd(28)} ${String(e.count).padStart(4)} req  ${String(e.up).padStart(8)} B up  types=${[...e.types].join('/')}  from=${[...e.targets].join('/')}`);
  for (const s of b.sockets.values()) log(`    websocket ${s.url} (${s.target}): ${s.framesSent} frames sent, ${s.bytesSent} B, ${s.binaryFramesSent} binary`);

  const remote = b.requests.filter((r) => {
    try {
      const u = new URL(r.url);
      return (u.protocol.startsWith('http') || u.protocol.startsWith('ws')) && !isLocal(u);
    } catch {
      return false;
    }
  });
  const unexpected = remote.filter((r) => !ALLOWED_REMOTE.includes(new URL(r.url).hostname));
  check(phase, 'no request to an unexpected remote host', unexpected.length === 0,
    `remote hosts: ${[...new Set(remote.map((r) => new URL(r.url).hostname))].join(', ') || 'none'}${unexpected.length ? `; UNEXPECTED: ${unexpected.map((r) => r.url).join(' ')}` : ''}`);
  check(phase, 'no request body sent to a remote host', remote.every((r) => r.body === null), `${remote.filter((r) => r.body !== null).length} with a body`);

  const withBody = b.requests.filter((r) => r.body !== null);
  const audioish = withBody.filter(
    (r) => r.bodyBinary || /audio|multipart|octet-stream/i.test(r.contentType) || /audio_base64/.test(r.body ?? '') || /^data:audio/.test(r.body ?? ''),
  );
  check(phase, 'no request carries audio (binary / audio / multipart bodies, audio_base64)', audioish.length === 0,
    `${withBody.length} requests with a body, content types: ${[...new Set(withBody.map((r) => r.contentType || '-'))].join(', ')}`);
  const binaryWs = [...b.sockets.values()].filter((s) => s.binaryFramesSent > 0 && !isLocal(new URL(s.url)));
  check(phase, 'no binary WebSocket frames to a remote host', binaryWs.length === 0, `${b.sockets.size} socket(s)`);

  const evals = b.evaluates();
  const badKeys = evals.filter((r) => {
    const j = json(r);
    return !j || typeof j !== 'object' || Object.keys(j).some((k) => !EVALUATE_KEYS.includes(k)) || !/application\/json/.test(r.contentType);
  });
  const keySets = new Map<string, number>();
  for (const r of evals) {
    const k = Object.keys(json(r) ?? {}).sort().join(',');
    keySets.set(k, (keySets.get(k) ?? 0) + 1);
  }
  const sizes = evals.map((r) => r.bodyBytes);
  check(phase, 'every evaluate body is JSON with only the expected keys', evals.length > 0 && badKeys.length === 0,
    `${evals.length} bodies; key sets: ${[...keySets].map(([k, n]) => `{${k}} x${n}`).join('; ')}; size ${Math.min(...sizes)}–${Math.max(...sizes)} B (avg ${Math.round(sizes.reduce((a, c) => a + c, 0) / Math.max(1, sizes.length))})`);

  const inWindow = b.requests.filter((r) => r.wall >= from && r.wall <= to);
  const up = inWindow.reduce((a, r) => a + r.bodyBytes, 0);
  const seconds = (to - from) / 1000;
  const windowEvals = inWindow.filter((r) => r.url.endsWith('/api/detection/evaluate'));
  const others = [...new Set(inWindow.filter((r) => !r.url.endsWith('/api/detection/evaluate')).map((r) => `${r.method} ${r.url.replace(/\?.*/, '')}`))];
  log(`[${phase}] monitoring window ${seconds.toFixed(1)}s: ${inWindow.length} requests (${windowEvals.length} evaluate), ${up} B uploaded in total vs ${Math.round(seconds * 16000 * 2)} B for the same audio as raw 16 kHz PCM; other requests: ${others.join(' | ') || 'none'}`);
  return { windowEvals, up, seconds };
}

async function phaseA(b: Browser, email: string) {
  await logIn(b, email);
  const started = await startWalk(b);
  const first = await waitFor('the first evaluate carrying a transcript (Vosk model loaded)', 180_000, () =>
    b.evaluates().find((r) => json(r)?.transcript),
  );
  log(`[A] first transcript ${((first.wall - started) / 1000).toFixed(1)}s after Start walk: "${json(first).transcript}"`);
  const from = Date.now();
  await sleep(MONITOR_MS);
  const to = Date.now();
  writeFileSync(join(OUT, 'dom-A-monitoring.txt'), await b.text());
  log(`[A] screenshot ${await b.screenshot('A-monitoring.png')}`);
  await endWalk(b);
  const { windowEvals } = audit('A', b, from, to);
  const transcripts = windowEvals.map((r) => json(r)?.transcript).filter(Boolean);
  check('A', 'evaluate ran every ~2 s during monitoring', windowEvals.length >= Math.floor(MONITOR_MS / 2000) - 2, `${windowEvals.length} in ${MONITOR_MS / 1000}s`);
  check('A', 'on-device transcript reached the server as text', transcripts.length > 0, transcripts.slice(0, 3).map((t) => `"${t}"`).join(', '));
  check('A', 'pitch envelope sent alongside the level envelope', windowEvals.some((r) => Array.isArray(json(r)?.f0_hz) && json(r).f0_hz.some((x: number) => x > 0)));
}

async function phaseB(b: Browser, email: string, token: string, marks: Mark[]) {
  await logIn(b, email);
  await startWalk(b);
  const { audio0, offAt, code } = await goOfflineBeforeCodeword('B', b, marks);
  const codeEnd = audio0 + code.end * 1000;
  const shown = await waitFor('the local countdown card', codeEnd - Date.now() + 20_000, async () => ((await countdownState(b)).card ? Date.now() : null));
  const state = await countdownState(b);
  writeFileSync(join(OUT, 'dom-B-offline-countdown.txt'), state.text);
  const shot = await b.screenshot('B-offline-countdown.png', 'Check-in');
  const carrier = b.evaluates().find((r) => r.wall >= offAt && said(CODEWORD, json(r)?.transcript));
  log(`[B] code word ended t=${code.end.toFixed(1)}s; evaluate carrying it at +${carrier ? ((carrier.wall - codeEnd) / 1000).toFixed(1) : '?'}s (${carrier?.failed ?? 'not failed'}); card at +${((shown - codeEnd) / 1000).toFixed(1)}s; screenshot ${shot}`);
  check('B', 'local countdown card appeared after the offline code word', true, `${((shown - codeEnd) / 1000).toFixed(1)}s after the code word ended`);
  check('B', 'offline countdown has "I\'m OK" and no "Send now"', !state.sendNow);
  const settled = Date.now() - 500;
  check('B', 'the code word only went out in requests that failed offline', !!carrier && b.evaluates().filter((r) => r.wall >= offAt && r.wall < settled).every((r) => !!r.failed),
    carrier ? `"${json(carrier).transcript}" -> ${carrier.failed}` : 'no evaluate carried it');
  const whileOffline = await rest('GET', '/api/status', undefined, token);
  check('B', 'server has no alert while the phone is offline', !whileOffline.pending_alert && !whileOffline.active_alert_id);

  await sleep(3000);
  await b.setOffline(false);
  const onAt = Date.now();
  const trig = await waitFor('an evaluate answered with trigger=true after reconnecting', 15_000, () =>
    b.evaluates().find((r) => r.wall >= onAt && r.status === 200 && response(r)?.trigger),
  );
  const status = await waitFor('GET /api/status -> pending_alert', 5000, async () => (await rest('GET', '/api/status', undefined, token)).pending_alert, 250);
  check('B', 'back online: the carried transcript re-sent and the fusion engine started the alert', said(CODEWORD, json(trig).transcript) && !!status,
    `${((trig.wall - onAt) / 1000).toFixed(1)}s after reconnect; transcript "${json(trig).transcript}"; pending_alert ${JSON.stringify(status)}; breakdown ${JSON.stringify(response(trig).confidence_breakdown)}`);
  const serverCard = await waitFor('the server countdown (with "Send now")', 10_000, async () => {
    const s = await countdownState(b);
    return s.card && s.sendNow ? s : null;
  }).catch(() => null);
  check('B', 'app switched to the server countdown (with "Send now")', !!serverCard);
  writeFileSync(join(OUT, 'dom-B-server-countdown.txt'), serverCard?.text ?? (await b.text()));
  await b.screenshot('B-server-countdown.png', 'Check-in');

  await b.click("I'm OK"); // cleanup through the UI: POST /api/alerts/{id}/resolve cancelled
  const cleared = await waitFor('the alert to be cancelled', 10_000, async () => !(await rest('GET', '/api/status', undefined, token)).pending_alert, 250).catch(() => false);
  const alert = await rest('GET', `/api/alerts/${status.alert_event_id}`, undefined, token);
  check('B', '"I\'m OK" cancelled the server alert (cleanup)', !!cleared && alert.resolution === 'cancelled', `resolution=${alert.resolution} method=${alert.resolution_method}`);
  await endWalk(b);
  audit('B', b, onAt, Date.now());
}

async function phaseC(b: Browser, email: string, token: string, marks: Mark[]) {
  const since = new Date().toISOString();
  await logIn(b, email);
  await startWalk(b);
  const { audio0, code } = await goOfflineBeforeCodeword('C', b, marks);
  const cancel = marks.find((m) => m.label === 'cancelword')!;
  const shown = await waitFor('the local countdown card', audio0 + code.end * 1000 - Date.now() + 20_000, async () => ((await countdownState(b)).card ? Date.now() : null));
  check('C', 'local countdown card appeared after the offline code word', true, `${((shown - audio0) / 1000 - code.end).toFixed(1)}s after the code word ended`);
  const cancelEnd = audio0 + cancel.end * 1000;
  const gone = await waitFor('the countdown to go away after the cancel word', cancelEnd - Date.now() + 20_000, async () => {
    const s = await countdownState(b);
    return !s.card && s.text.includes('Check-in cancelled.') ? Date.now() : null;
  });
  writeFileSync(join(OUT, 'dom-C-cancelled.txt'), await b.text());
  await b.screenshot('C-offline-cancelled.png', 'Check-in cancelled.');
  check('C', 'offline cancel word removed the countdown ("Check-in cancelled.")', gone > shown, `${((gone - cancelEnd) / 1000).toFixed(1)}s after the cancel word ended (card was up ${((gone - shown) / 1000).toFixed(1)}s)`);

  await b.setOffline(false);
  const onAt = Date.now();
  const after = await waitFor('3 evaluates answered after reconnecting', 15_000, () => {
    const ok = b.evaluates().filter((r) => r.wall >= onAt && r.status === 200 && r.responseText);
    return ok.length >= 3 ? ok : null;
  });
  const status = await rest('GET', '/api/status', undefined, token);
  const alerts = await rest('GET', `/api/alerts?since=${encodeURIComponent(since)}`, undefined, token);
  check('C', 'back online: no trigger, no pending/active alert, no new alert',
    after.every((r) => !response(r).trigger) && !status.pending_alert && !status.active_alert_id && alerts.items.length === 0,
    `re-sent transcripts: ${after.map((r) => JSON.stringify(json(r).transcript ?? '')).join(', ')}; alerts since phase start: ${alerts.items.length}`);
  check('C', 'the code word was not re-sent after the cancel word', after.every((r) => !said(CODEWORD, json(r).transcript)));
  await endWalk(b);
  audit('C', b, onAt, Date.now());
}

// ─── main ────────────────────────────────────────────────────────────────────────────────────────
async function main() {
  mkdirSync(OUT, { recursive: true });
  log(`API ${API}, app ${APP}, evidence in ${OUT}`);
  if (!(await fetch(`${API}/docs`).catch(() => null))?.ok) throw new Error(`user backend not reachable at ${API}`);
  const appRes = await fetch(APP).catch(() => null);
  if (!appRes?.ok) throw new Error(`Expo web not reachable at ${APP}`);

  log('synthesizing fake-mic audio (Windows TTS)');
  const tts = synthesize(OUT, {
    chat1: "Hi, it's me. I'm just walking home from the library now.",
    chat2: 'The weather is really nice this evening, a little cold though.',
    chat3: 'I think I will pick up some groceries on the way back.',
    chat4: 'Did you watch the game last night? It was a close one.',
    chat5: "Let me know when you get home, and we'll talk about the weekend.",
    warm: 'testing one two three',
    codeword: CODEWORD,
    cancelword: CANCELWORD,
  });
  // A: continuous conversation (looped by Chrome).
  const chat = ['chat1', 'chat2', 'chat3', 'chat4', 'chat5'];
  let at = 0.5;
  const partsA: [number, string, Pcm][] = [];
  for (const k of chat) {
    partsA.push([at, k, tts[k]]);
    at += tts[k].length / RATE + 1.2;
  }
  const wavA = join(OUT, 'mic-A-conversation.wav');
  compose(wavA, at + 0.5, partsA);
  // B / C: warm-up phrase until Vosk is up, a gap to go offline in, then the code word (C: then the cancel word).
  const warmParts: [number, string, Pcm][] = [2, 6.5, 11, 15.5, 20].map((s) => [s, 'warm', tts.warm]);
  const wavB = join(OUT, 'mic-B-codeword.wav');
  const marksB = compose(wavB, 45, [...warmParts, [30, 'codeword', tts.codeword], [34, 'codeword2', tts.codeword]]);
  const wavC = join(OUT, 'mic-C-codeword-cancel.wav');
  const marksC = compose(wavC, 55, [...warmParts, [30, 'codeword', tts.codeword], [39, 'cancelword', tts.cancelword], [43, 'cancelword2', tts.cancelword]]);

  const email = `web-accept-${randomUUID()}@test.dev`;
  const { access_token: token } = await rest('POST', '/api/auth/signup', { email, password: PASSWORD, name: 'Acceptance Walker' });
  await rest('PUT', '/api/config/codeword', { phrase: CODEWORD }, token);
  await rest('PUT', '/api/config/cancelword', { phrase: CANCELWORD }, token);
  await rest('PUT', '/api/config/sensitivity', { level: 'medium' }, token);
  await rest('POST', '/api/contacts', { name: 'Test Contact', phone: fictionalPhone(), role: 'primary' }, token);
  log(`test user ${email}`);

  const phases: [string, string, boolean, (b: Browser) => Promise<void>][] = [
    ['A', wavA, true, (b) => phaseA(b, email)],
    ['B', wavB, false, (b) => phaseB(b, email, token, marksB)],
    ['C', wavC, false, (b) => phaseC(b, email, token, marksC)],
  ];
  try {
    for (const [name, wav, loop, run] of phases) {
      if (!PHASES.includes(name)) continue;
      log(`── phase ${name} (${wav}) ──`);
      const b = await Browser.launch(name, wav, loop);
      try {
        await run(b);
      } catch (err) {
        check(name, 'phase completed', false, err instanceof Error ? err.message : String(err));
        writeFileSync(join(OUT, `dom-${name}-failure.txt`), await b.text());
        await b.screenshot(`${name}-failure.png`).catch(() => {});
      } finally {
        await b.close();
      }
    }
  } finally {
    // leave nothing pending for the test user
    const s = await rest('GET', '/api/status', undefined, token).catch(() => null);
    if (s?.pending_alert) {
      await rest('POST', `/api/alerts/${s.pending_alert.alert_event_id}/resolve`, { resolution: 'cancelled', resolution_method: 'app_cancel' }, token).catch(() => {});
      log(`cleanup: cancelled pending alert ${s.pending_alert.alert_event_id}`);
    }
    await rest('POST', '/api/detection/session/stop', undefined, token).catch(() => {});
  }

  writeFileSync(join(OUT, 'results.json'), JSON.stringify({ email, results }, null, 1));
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed${failed.length ? `; FAILED: ${failed.map((f) => `[${f.phase}] ${f.name}`).join('; ')}` : ''}`);
  console.log(`evidence: ${OUT}`);
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
