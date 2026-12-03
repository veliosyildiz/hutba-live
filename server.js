/* Hutba Live: Server
   - liefert die Zuhörerseite (/live) und das Steuerpult (/admin)
   - hält den aktuellen Stand (Text, Phase, Satz) und verteilt ihn in Echtzeit an alle Handys (Socket.io)
   - übersetzt die Hutba mit der Claude-API (nur das Steuerpult darf das)
   - erzeugt die Vorlesestimme mit Google Text-to-Speech und speichert sie zwischen */
import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import QRCode from 'qrcode';
import Anthropic from '@anthropic-ai/sdk';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const GOOGLE_TTS_KEY = process.env.GOOGLE_TTS_KEY || '';
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const DATA = path.join(here, 'data');
fs.mkdirSync(DATA, { recursive: true });

if (!ADMIN_PASSWORD) console.warn('WARNUNG: ADMIN_PASSWORD ist nicht gesetzt. Das Steuerpult ist gesperrt, bis es gesetzt ist.');
if (!process.env.ANTHROPIC_API_KEY) console.warn('Hinweis: ANTHROPIC_API_KEY fehlt. Übersetzen mit KI geht dann nicht.');
if (!GOOGLE_TTS_KEY) console.warn('Hinweis: GOOGLE_TTS_KEY fehlt. Die Handys lesen dann mit ihrer eigenen Gerätestimme vor.');

/* ---------- Stand ---------- */
const KINDS = ['text', 'verse', 'hadith', 'dua'];
const FIELDS = ['o', 'tr', 'ref', 'de', 'en', 'arb', 'ku'];
const STATE_FILE = path.join(DATA, 'state.json');
let st = { ver: 0, script: [], phase: 'wait', a: -1, frac: 0, t0: 0 };
try { st = { ...st, ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) }; } catch { /* erster Start */ }
const save = () => fs.writeFile(STATE_FILE, JSON.stringify(st), () => {});

function cleanScript(arr) {
  if (!Array.isArray(arr)) return null;
  return arr.slice(0, 400).map(x => {
    const o = { k: KINDS.includes(x && x.k) ? x.k : 'text' };
    for (const f of FIELDS) o[f] = String((x && x[f]) ?? '').slice(0, 5000);
    return o;
  }).filter(x => x.o.trim());
}
const isAr = s => s.k !== 'text';
const pub = () => ({ ver: st.ver, script: st.script, phase: st.phase, a: st.a, frac: st.frac, t0: st.t0, tts: !!GOOGLE_TTS_KEY });
const pos = () => ({ ver: st.ver, phase: st.phase, a: st.a, frac: st.frac, t0: st.t0 });

/* ---------- Web ---------- */
const app = express();
app.set('trust proxy', true);
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: false } });

app.use(express.static(path.join(here, 'public'), { extensions: ['html'], maxAge: '5m' }));
app.get('/', (req, res) => res.redirect('/live'));
app.get('/ping', (req, res) => res.type('text').send('ok'));   // hält den kostenlosen Server während der Hutba wach

/* QR-Code zeigt immer auf /live dieser Adresse: bleibt gleich, solange die Adresse gleich bleibt */
app.get('/qr.svg', async (req, res) => {
  const url = (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '') + '/live';
  res.type('image/svg+xml').send(await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }));
});
app.get('/api/url', (req, res) => res.json({ url: (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '') + '/live' }));

/* ---------- Vorlesestimme (Google Text-to-Speech), pro Satz und Sprache einmal erzeugt ---------- */
const TTS_LANG = { de: 'de-DE', en: 'en-US', ar: 'ar-XA' };   // Kurdisch bietet Google nicht an: dort nur Text
const ttsVoice = l => process.env['TTS_VOICE_' + l.toUpperCase()] || '';
const TTS_DIR = path.join(DATA, 'tts');
fs.mkdirSync(TTS_DIR, { recursive: true });
const ttsJobs = new Map();

function ttsText(s, lang) {
  if (lang === 'ar') return isAr(s) ? '' : s.arb;   // Verse rezitiert der Imam selbst
  return s[lang] || '';
}
async function synth(text, lang) {
  const voice = { languageCode: TTS_LANG[lang] };
  if (ttsVoice(lang)) voice.name = ttsVoice(lang);
  const r = await fetch((process.env.GOOGLE_TTS_URL || 'https://texttospeech.googleapis.com/v1/text:synthesize') + '?key=' + encodeURIComponent(GOOGLE_TTS_KEY), {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ input: { text: text.slice(0, 4500) }, voice, audioConfig: { audioEncoding: 'MP3', speakingRate: Number(process.env.TTS_RATE || 1.05) } }),
  });
  if (!r.ok) throw new Error('Google TTS ' + r.status + ': ' + (await r.text()).slice(0, 300));
  const j = await r.json();
  return Buffer.from(j.audioContent, 'base64');
}
function ttsFile(text, lang) {
  const h = crypto.createHash('sha1').update(lang + '|' + (ttsVoice(lang)) + '|' + text).digest('hex');
  return path.join(TTS_DIR, h + '.mp3');
}
function getTts(text, lang) {
  const f = ttsFile(text, lang);
  if (fs.existsSync(f)) return Promise.resolve(f);
  if (!ttsJobs.has(f)) ttsJobs.set(f, synth(text, lang).then(buf => { fs.writeFileSync(f, buf); return f; }).finally(() => ttsJobs.delete(f)));
  return ttsJobs.get(f);
}
app.get('/tts/:ver/:lang/:i.mp3', async (req, res) => {
  const { lang } = req.params, i = Number(req.params.i);
  if (!GOOGLE_TTS_KEY || !TTS_LANG[lang] || Number(req.params.ver) !== st.ver || !st.script[i]) return res.sendStatus(404);
  const text = ttsText(st.script[i], lang);
  if (!text.trim()) return res.sendStatus(404);
  try { res.set('cache-control', 'public, max-age=86400').sendFile(await getTts(text, lang)); }
  catch (e) { console.error(e.message); res.sendStatus(502); }
});
/* nach dem Übersetzen alle Audios im Hintergrund vorbereiten, damit es freitags sofort klingt */
async function warmTts(ver) {
  if (!GOOGLE_TTS_KEY) return;
  for (const lang of Object.keys(TTS_LANG)) for (const s of st.script) {
    if (st.ver !== ver) return;
    const t = ttsText(s, lang);
    if (t.trim()) await getTts(t, lang).catch(e => console.error(e.message));
  }
  console.log('Audios fertig für Version', ver);
}

/* ---------- Übersetzen mit Claude ---------- */
const anthropic = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null;
const PROMPT = (tr, de) => `Du bereitest eine Freitagspredigt (Hutba) für eine Live-Übersetzung vor.
Zerlege den folgenden türkischen Text in einzelne Sätze in der Reihenfolge des Vortrags.
Arabische Passagen (Koranverse, Hadithe, Bittgebete) bleiben je ein eigener Block mit "kind": "verse", "hadith" oder "dua" und der Quellenangabe in "ref". Die türkische Bedeutung (Meal), die im Text direkt danach steht (oft in Klammern oder mit „buyuruyor ki“ eingeleitet), gehört als "tr" zu diesem Block und darf NICHT zusätzlich als eigener text-Block erscheinen, sonst steht die Übersetzung doppelt da. Bei arabischen Blöcken übersetzt du in "de", "en" und "ku" diese Bedeutung; "arb" bleibt leer.
Ist unten eine deutsche Fassung angegeben, übernimm für "de" deren Sätze wörtlich und ordne sie den passenden türkischen Sätzen zu, statt selbst zu übersetzen. Ist keine angegeben, übersetze jeden Satz ins Deutsche, würdevoll und gut vorlesbar.
"en" (Englisch), "arb" (Arabisch, Hocharabisch) und "ku" (Kurdisch, Kurmancî in lateinischer Schrift) übersetzt du immer selbst, ebenso würdevoll und gut vorlesbar.
Antworte nur mit einem JSON-Array, ohne Erklärung davor oder danach:
[{"kind":"text|verse|hadith|dua","original":"…","tr":"türkische Bedeutung, nur bei arabischen Blöcken","ref":"…","de":"…","en":"…","arb":"…","ku":"…"}]

TÜRKISCHER TEXT:
${tr}

DEUTSCHE FASSUNG (optional):
${de || 'keine'}`;

function parseItems(raw) {
  const a = raw.indexOf('['), b = raw.lastIndexOf(']');
  if (a < 0 || b < a) throw new Error('Die KI hat keine Liste geliefert.');
  const arr = JSON.parse(raw.slice(a, b + 1));
  return cleanScript(arr.filter(x => x && x.original).map(x => ({
    k: KINDS.includes(x.kind) ? x.kind : 'text', o: x.original, tr: x.tr || '', ref: x.ref || '',
    de: x.de || '', en: x.en || '', arb: x.arb || '', ku: x.ku || '',
  })));
}

async function translate(socket, { tr, de }) {
  if (!anthropic) return socket.emit('prep:error', 'Der API-Schlüssel für die KI (ANTHROPIC_API_KEY) fehlt auf dem Server.');
  tr = String(tr || '').slice(0, 60000); de = String(de || '').slice(0, 60000);
  if (!tr.trim()) return socket.emit('prep:error', 'Bitte zuerst den türkischen Text einfügen.');
  try {
    const req = {
      model: MODEL,
      max_tokens: 64000,
      thinking: { type: 'between_tools' },    // reine Übersetzung: ohne Nachdenk-Schritt, schneller und günstiger
      output_config: { effort: 'medium' },
      messages: [{ role: 'user', content: PROMPT(tr, de) }],
    };
    let text = '', done = 0;
    const open = r => {
      text = ''; done = 0;
      const s = anthropic.messages.stream(r);
      s.on('text', d => {
        text += d;
        const n = (text.match(/"original"\s*:/g) || []).length;
        if (n !== done) { done = n; socket.emit('prep:progress', n); }
      });
      return s;
    };
    let stream = open(req);
    try { await stream.emitted('connect'); }
    catch (e) {
      /* anderes Modell eingestellt, das diese Einstellungen nicht kennt: mit Standardwerten nochmal */
      if (!(e instanceof Anthropic.BadRequestError)) throw e;
      console.warn('Anfrage abgelehnt (' + e.message + '), versuche es mit Standardeinstellungen');
      delete req.thinking; delete req.output_config;
      stream = open(req);
    }
    const msg = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') throw new Error('Die KI hat die Übersetzung abgelehnt.');
    if (msg.stop_reason === 'max_tokens') throw new Error('Der Text ist zu lang für einen Durchgang. Bitte in zwei Teilen übersetzen.');
    const items = parseItems(text);
    if (!items.length) throw new Error('Die KI hat keine Sätze geliefert.');
    console.log(`Übersetzt: ${items.length} Sätze, ${msg.usage.input_tokens} Eingabe- / ${msg.usage.output_tokens} Ausgabe-Tokens`);
    socket.emit('prep:done', items);
  } catch (e) {
    console.error('Übersetzen fehlgeschlagen:', e.message);
    const m = e instanceof Anthropic.AuthenticationError ? 'Der API-Schlüssel für die KI stimmt nicht.'
      : e instanceof Anthropic.RateLimitError ? 'Die KI ist gerade ausgelastet. Bitte in einer Minute nochmal.'
      : e instanceof Anthropic.APIError ? 'Fehler bei der KI (' + (e.status || '?') + '). Bitte nochmal versuchen.'
      : e.message;
    socket.emit('prep:error', m);
  }
}

/* ---------- Echtzeit ---------- */
const okPw = pw => ADMIN_PASSWORD && typeof pw === 'string' &&
  crypto.timingSafeEqual(crypto.createHash('sha256').update(pw).digest(), crypto.createHash('sha256').update(ADMIN_PASSWORD).digest());
const listeners = () => io.sockets.adapter.rooms.get('hoerer')?.size || 0;
const countToAdmins = () => io.to('admin').emit('count', listeners());

io.on('connection', socket => {
  const admin = socket.handshake.auth?.role === 'admin';
  if (admin) {
    if (!okPw(socket.handshake.auth.pw)) { socket.emit('auth', false); socket.disconnect(true); return; }
    socket.join('admin'); socket.emit('auth', true); socket.emit('state', pub()); socket.emit('count', listeners());

    socket.on('script', arr => {
      const s = cleanScript(arr); if (!s) return;
      st.script = s; st.ver = Date.now();
      if (st.a >= s.length) st.a = s.length - 1;
      save(); io.emit('state', pub()); warmTts(st.ver);
    });
    socket.on('phase', p => {
      if (!['wait', 'live', 'end'].includes(p)) return;
      st.phase = p;
      if (p === 'live') { st.t0 = Date.now(); st.a = -1; st.frac = 0; }
      save(); io.emit('pos', pos());
    });
    socket.on('pos', d => {
      if (!d || st.phase !== 'live') return;
      const a = Math.max(-1, Math.min(st.script.length - 1, Math.trunc(Number(d.a))));
      const frac = Math.max(0, Math.min(1, Number(d.frac) || 0));
      if (Number.isNaN(a)) return;
      st.a = a; st.frac = frac; io.emit('pos', pos());
      clearTimeout(socket.saveT); socket.saveT = setTimeout(save, 2000);
    });
    socket.on('prep', d => translate(socket, d || {}));
  } else {
    socket.join('hoerer'); socket.emit('state', pub()); countToAdmins();
    socket.on('hello', () => socket.emit('state', pub()));
    socket.on('disconnect', countToAdmins);
  }
});

server.listen(PORT, () => console.log(`Hutba Live läuft auf http://localhost:${PORT}  (Zuhörer: /live, Steuerpult: /admin)`));
