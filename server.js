/* Hutba Live: Server
   - liefert die Zuhörerseite (/live) und das Steuerpult (/admin)
   - hält den aktuellen Stand (Text, Phase, Satz) und verteilt ihn in Echtzeit an alle Handys (Socket.io)
   - übersetzt die Hutba mit Gemini (Google AI Studio) oder der Claude-API (nur das Steuerpult darf das)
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
if (!process.env.GEMINI_API_KEY && !process.env.ANTHROPIC_API_KEY) console.warn('Hinweis: kein KI-Schlüssel (GEMINI_API_KEY oder ANTHROPIC_API_KEY). Übersetzen geht dann nicht.');
if (!GOOGLE_TTS_KEY) console.warn('Hinweis: GOOGLE_TTS_KEY fehlt. Die Handys lesen dann mit ihrer eigenen Gerätestimme vor.');

/* ---------- Stand ---------- */
const KINDS = ['text', 'verse', 'hadith', 'dua'];
const FIELDS = ['o', 'tr', 'ref', 'de', 'en', 'arb', 'ku'];
const STATE_FILE = path.join(DATA, 'state.json');
let st = { ver: 0, script: [], phase: 'wait', a: -1, frac: 0, t0: 0, rate: 1 };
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
const pub = () => ({ ver: st.ver, script: st.script, phase: st.phase, a: st.a, frac: st.frac, t0: st.t0, tts: !!GOOGLE_TTS_KEY, rate: st.rate });
const pos = () => ({ ver: st.ver, phase: st.phase, a: st.a, frac: st.frac, t0: st.t0 });

/* ---------- Web ---------- */
const app = express();
app.set('trust proxy', true);
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: false } });

/* Seiten immer frisch vom Server prüfen lassen, damit nach einem Update niemand eine alte Version sieht */
app.use(express.static(path.join(here, 'public'), { extensions: ['html'], maxAge: 0, setHeaders: res => res.set('cache-control', 'no-cache') }));
app.get('/', (req, res) => res.redirect('/live'));
const VERSION = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
app.get('/api/version', (req, res) => res.json({ version: VERSION }));
app.get('/ping', (req, res) => res.type('text').send('ok'));   // hält den kostenlosen Server während der Hutba wach

/* QR-Code zeigt immer auf /live dieser Adresse: bleibt gleich, solange die Adresse gleich bleibt */
app.get('/qr.svg', async (req, res) => {
  const url = (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '') + '/live';
  res.type('image/svg+xml').send(await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }));
});
app.get('/api/url', (req, res) => res.json({ url: (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '') + '/live' }));

/* ---------- Vorlesestimme (Google Text-to-Speech), pro Satz und Sprache einmal erzeugt ---------- */
const TTS_LANG = { de: 'de-DE', en: 'en-US', ar: 'ar-XA' };   // Kurdisch bietet Google nicht an: dort nur Text
/* natürlichste Google-Stimmen (Chirp 3 HD, ruhige Männerstimme); lehnt Google eine ab, nimmt der Server die Standardstimme */
const TTS_DEFAULT_VOICE = { de: 'de-DE-Chirp3-HD-Charon', en: 'en-US-Chirp3-HD-Charon', ar: 'ar-XA-Chirp3-HD-Charon' };
const badVoice = new Set();
const ttsVoice = l => { const v = process.env['TTS_VOICE_' + l.toUpperCase()] ?? TTS_DEFAULT_VOICE[l] ?? ''; return badVoice.has(v) ? '' : v; };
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
  if (!r.ok) {
    const msg = (await r.text()).slice(0, 300);
    if (r.status === 400 && voice.name) { console.warn('Stimme', voice.name, 'abgelehnt, nehme Standardstimme:', msg); badVoice.add(voice.name); return synth(text, lang); }
    throw new Error('Google TTS ' + r.status + ': ' + msg);
  }
  const j = await r.json();
  return padMp3(Buffer.from(j.audioContent, 'base64'), 250);
}
/* Vor jeden Satz etwas Stille setzen: Handys und Bluetooth-Kopfhörer schneiden sonst die ersten Silben ab.
   Dafür stumme MP3-Frames im selben Format wie die Datei davorhängen (Kopf vom ersten Frame, Rest Nullen = Stille). */
function padMp3(b, ms) {
  let o = 0;
  if (b.length > 10 && b.toString('latin1', 0, 3) === 'ID3') o = 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127));
  for (; o + 4 <= b.length; o++) {
    if (b[o] !== 0xff || (b[o + 1] & 0xe0) !== 0xe0) continue;
    const v = (b[o + 1] >> 3) & 3, layer = (b[o + 1] >> 1) & 3, bi = b[o + 2] >> 4, si = (b[o + 2] >> 2) & 3;
    if (v === 1 || layer !== 1 || bi === 0 || bi === 15 || si === 3) continue;
    const br = BR[v === 3 ? 1 : 2][bi] * 1000, sr = SR[v][si], spf = v === 3 ? 1152 : 576;
    const len = Math.floor((spf / 8) * br / sr);
    const f = Buffer.alloc(len); b.copy(f, 0, o, o + 4); f[1] |= 1; f[2] &= ~2;   // ohne CRC, ohne Padding-Byte
    const n = Math.ceil(ms / (spf / sr * 1000));
    return Buffer.concat([b.subarray(0, o), ...Array(n).fill(f), b.subarray(o)]);
  }
  return b;
}
function ttsFile(text, lang) {
  const h = crypto.createHash('sha1').update('p250|' + lang + '|' + (ttsVoice(lang)) + '|' + text).digest('hex');
  return path.join(TTS_DIR, h + '.mp3');
}
function getTts(text, lang) {
  const f = ttsFile(text, lang);
  if (fs.existsSync(f)) return Promise.resolve(f);
  if (!ttsJobs.has(f)) ttsJobs.set(f, synth(text, lang).then(buf => { fs.writeFileSync(f, buf); return f; }).finally(() => ttsJobs.delete(f)));
  return ttsJobs.get(f);
}
/* Länge einer MP3 in Millisekunden (Frames zählen), damit der Server weiß, wann ein Satz zu Ende gesprochen ist */
const BR = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
const SR = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
function mp3Ms(b) {
  let o = 0, ms = 0, frames = 0;
  if (b.length > 10 && b.toString('latin1', 0, 3) === 'ID3') o = 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127));
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff || (b[o + 1] & 0xe0) !== 0xe0) { o++; continue; }
    const v = (b[o + 1] >> 3) & 3, layer = (b[o + 1] >> 1) & 3, bi = b[o + 2] >> 4, si = (b[o + 2] >> 2) & 3, pad = (b[o + 2] >> 1) & 1;
    if (v === 1 || layer !== 1 || bi === 0 || bi === 15 || si === 3) { o++; continue; }
    const br = BR[v === 3 ? 1 : 2][bi] * 1000, sr = SR[v][si], spf = v === 3 ? 1152 : 576;
    const len = Math.floor((spf / 8) * br / sr) + pad;
    if (len < 4) { o++; continue; }
    ms += spf / sr * 1000; frames++; o += len;
  }
  return frames > 2 ? Math.round(ms) : 0;
}
const durs = new Map();
async function ttsMs(text, lang) {
  const f = await getTts(text, lang);
  if (!durs.has(f)) { let ms = 0; try { ms = mp3Ms(fs.readFileSync(f)); } catch { } durs.set(f, ms || text.length * 70); }
  return durs.get(f);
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

/* Fehlermeldungen fürs Steuerpult, auf Deutsch und Türkisch */
const ERR = {
  nolist: ['Die KI hat keine Liste geliefert.', 'Yapay zekâ bir liste vermedi.'],
  refused: ['Die KI hat die Übersetzung abgelehnt.', 'Yapay zekâ çeviriyi reddetti.'],
  toolong: ['Der Text ist zu lang für einen Durchgang. Bitte in zwei Teilen übersetzen.', 'Metin tek seferde çevrilemeyecek kadar uzun. Lütfen iki parça hâlinde çevirin.'],
  nomodel: ['Mit diesem Gemini-Schlüssel ist kein passendes Modell verfügbar.', 'Bu Gemini anahtarıyla uygun bir model yok.'],
  badkey: ['Der Schlüssel für die KI stimmt nicht oder ist nicht freigeschaltet.', 'Yapay zekâ anahtarı yanlış veya etkin değil.'],
  quota: ['Das Gemini-Kontingent bzw. Guthaben ist gerade aufgebraucht. In ein paar Minuten nochmal versuchen oder Guthaben aufladen.', 'Gemini kotası veya bakiyesi şu an bitti. Birkaç dakika sonra tekrar deneyin veya bakiye yükleyin.'],
  overload: ['Die KI ist gerade überlastet ({x}). Bitte in einer Minute nochmal versuchen.', 'Yapay zekâ şu an aşırı yoğun ({x}). Lütfen bir dakika sonra tekrar deneyin.'],
  blocked: ['Gemini hat den Text abgelehnt ({x}).', 'Gemini metni reddetti ({x}).'],
  aborted: ['Gemini hat abgebrochen ({x}).', 'Gemini yarıda kesti ({x}).'],
  other: ['Fehler bei der KI ({x}).', 'Yapay zekâ hatası ({x}).'],
  nokey: ['Auf dem Server ist kein KI-Schlüssel eingetragen (GEMINI_API_KEY oder ANTHROPIC_API_KEY).', 'Sunucuda yapay zekâ anahtarı yok (GEMINI_API_KEY veya ANTHROPIC_API_KEY).'],
  notext: ['Bitte zuerst den Text der Hutba einfügen.', 'Lütfen önce hutbe metnini yapıştırın.'],
  nosent: ['Die KI hat keine Sätze geliefert.', 'Yapay zekâ hiç cümle vermedi.'],
};
const fail = (key, x = '') => Object.assign(new Error(ERR[key][0].replace('{x}', x)), { key, x });
const msgFor = (e, ui) => e.key ? ERR[e.key][ui === 'tr' ? 1 : 0].replace('{x}', e.x || '') : e.message;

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

/* Nur die deutsche Fassung vorhanden: die KI erzeugt auch den türkischen Text, dem das Mikrofon folgt */
const PROMPT_DE = de => `Du bereitest eine Freitagspredigt (Hutba) für eine Live-Übersetzung vor. Der Imam hält sie auf Türkisch, vorhanden ist aber nur die deutsche Fassung.
Zerlege den folgenden deutschen Text in einzelne Sätze in der Reihenfolge des Vortrags. Übernimm für "de" jeden Satz wörtlich.
Schreibe für "original" den Satz so, wie ihn ein Imam der IGMG auf Türkisch vortragen würde: gehobenes Predigt-Türkisch mit den üblichen Wendungen (z. B. „Muhterem Müslümanlar!“, „Yüce Rabbimiz buyuruyor ki“).
Koranverse, Hadithe und Bittgebete werden ein eigener Block mit "kind": "verse", "hadith" oder "dua" und der Quellenangabe in "ref" (z. B. „Āl ʿImrān, 3:67“). In "original" steht dann der arabische Originaltext (genau, mit Vokalzeichen; nur wenn du ihn sicher kennst, sonst die türkische Bedeutung), in "tr" die türkische Bedeutung, in "de" die deutsche Bedeutung aus dem Text. Die Bedeutung darf NICHT zusätzlich als eigener text-Block erscheinen. "arb" bleibt bei diesen Blöcken leer.
"en" (Englisch), "arb" (Arabisch, Hocharabisch) und "ku" (Kurdisch, Kurmancî in lateinischer Schrift) übersetzt du selbst, würdevoll und gut vorlesbar.
Antworte nur mit einem JSON-Array, ohne Erklärung davor oder danach:
[{"kind":"text|verse|hadith|dua","original":"…","tr":"türkische Bedeutung, nur bei arabischen Blöcken","ref":"…","de":"…","en":"…","arb":"…","ku":"…"}]

DEUTSCHER TEXT:
${de}`;

function parseItems(raw) {
  const a = raw.indexOf('['), b = raw.lastIndexOf(']');
  if (a < 0 || b < a) throw fail('nolist');
  const arr = JSON.parse(raw.slice(a, b + 1));
  return cleanScript(arr.filter(x => x && x.original).map(x => ({
    k: KINDS.includes(x.kind) ? x.kind : 'text', o: x.original, tr: x.tr || '', ref: x.ref || '',
    de: x.de || '', en: x.en || '', arb: x.arb || '', ku: x.ku || '',
  })));
}

/* Claude: Antwort wird gestreamt, onText bekommt jedes Textstück */
async function viaClaude(prompt, onText) {
  const req = {
    model: MODEL,
    max_tokens: 64000,
    thinking: { type: 'between_tools' },    // reine Übersetzung: ohne Nachdenk-Schritt, schneller und günstiger
    output_config: { effort: 'medium' },
    messages: [{ role: 'user', content: prompt }],
  };
  const open = r => { const s = anthropic.messages.stream(r); s.on('text', onText); return s; };
  let stream = open(req);
  try { await stream.emitted('connect'); }
  catch (e) {
    /* anderes Modell eingestellt, das diese Einstellungen nicht kennt: mit Standardwerten nochmal */
    if (!(e instanceof Anthropic.BadRequestError)) throw e;
    console.warn('Anfrage abgelehnt (' + e.message + '), versuche es mit Standardeinstellungen');
    delete req.thinking; delete req.output_config;
    onText(null);
    stream = open(req);
  }
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') throw fail('refused');
  if (msg.stop_reason === 'max_tokens') throw fail('toolong');
  return `Claude ${MODEL}, ${msg.usage.input_tokens} Eingabe- / ${msg.usage.output_tokens} Ausgabe-Tokens`;
}

/* ---------- Gemini (Google AI Studio) ---------- */
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI = process.env.GEMINI_URL || 'https://generativelanguage.googleapis.com/v1beta';
let geminiModels = null;   // Kandidaten, bestes zuerst
/* Ohne feste Vorgabe die „Flash“-Modelle nehmen, die der Schlüssel anbietet (schnell, im Gratis-Kontingent): neueste stabile zuerst, dann Vorschau-Versionen und Lite als Ausweichmöglichkeit */
async function geminiCandidates() {
  if (process.env.GEMINI_MODEL) return [process.env.GEMINI_MODEL];
  if (geminiModels && geminiModels.length) return geminiModels;
  const r = await fetch(`${GEMINI}/models?pageSize=200`, { headers: { 'x-goog-api-key': GEMINI_API_KEY } });
  if (!r.ok) throw geminiError(r.status, await r.text());
  const ms = ((await r.json()).models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace(/^models\//, ''));
  const ver = n => (n.match(/gemini-(\d+(?:\.\d+)?)/) || [0, 0])[1] * 1;
  const byVer = (x, y) => ver(y) - ver(x);
  const flash = ms.filter(n => /^gemini-.*flash/.test(n) && !/image|tts|audio|live|embed|thinking/.test(n));
  const stable = flash.filter(n => /^gemini-\d+(\.\d+)?-flash$/.test(n)).sort(byVer);
  const other = flash.filter(n => !stable.includes(n) && !/lite/.test(n)).sort(byVer);
  const lite = flash.filter(n => /^gemini-\d+(\.\d+)?-flash-lite$/.test(n)).sort(byVer);
  geminiModels = [...new Set([...stable.slice(0, 2), ...other.slice(0, 2), ...lite.slice(0, 1)])];
  if (!geminiModels.length) geminiModels = ms.filter(n => n.startsWith('gemini')).slice(0, 3);
  if (!geminiModels.length) throw fail('nomodel');
  console.log('Gemini-Modelle:', geminiModels.join(', '));
  return geminiModels;
}
function geminiError(status, body) {
  let msg = ''; try { msg = JSON.parse(body).error.message; } catch { msg = String(body).slice(0, 200); }
  console.error('Gemini', status, msg);
  if (status === 400 && /API key/i.test(msg) || status === 401 || status === 403) return fail('badkey');
  const e = status === 429 ? fail('quota')
    : status >= 500 ? fail('overload', status)
    : fail('other', 'Gemini ' + status + ': ' + msg);
  e.retry = status === 429 || status === 404 || status >= 500;
  return e;
}
async function geminiOnce(model, prompt, onText) {
  const r = await fetch(`${GEMINI}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.3 },
    }),
  });
  if (!r.ok) throw geminiError(r.status, await r.text());
  /* Server-Sent Events: Zeilen „data: {…}“ */
  const dec = new TextDecoder(); let buf = '', finish = '', usage = null;
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    let k;
    while ((k = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, k).trim(); buf = buf.slice(k + 1);
      if (!line.startsWith('data:')) continue;
      let ev; try { ev = JSON.parse(line.slice(5)); } catch { continue; }
      if (ev.error) throw geminiError(ev.error.code || 500, JSON.stringify(ev));
      const c = ev.candidates && ev.candidates[0];
      if (c) {
        for (const p of (c.content && c.content.parts) || []) if (p.text && !p.thought) onText(p.text);
        if (c.finishReason) finish = c.finishReason;
      }
      if (ev.usageMetadata) usage = ev.usageMetadata;
      if (ev.promptFeedback && ev.promptFeedback.blockReason) throw fail('blocked', ev.promptFeedback.blockReason);
    }
  }
  if (finish === 'MAX_TOKENS') throw fail('toolong');
  if (finish && finish !== 'STOP') throw fail('aborted', finish);
  return `Gemini ${model}` + (usage ? `, ${usage.promptTokenCount} Eingabe- / ${usage.candidatesTokenCount} Ausgabe-Tokens` : '');
}
/* Überlastung (503) oder Kontingent (429) kommen bei Gemini öfter vor: kurz warten, nochmal, dann das nächste Modell */
async function viaGemini(prompt, onText) {
  const models = await geminiCandidates();
  let last;
  for (const model of models) {
    for (let t = 0; t < 2; t++) {
      try { return await geminiOnce(model, prompt, onText); }
      catch (e) {
        last = e;
        if (!e.retry) throw e;
        console.warn(`Gemini ${model} Versuch ${t + 1}: ${e.message}`);
        onText(null);
        await new Promise(r => setTimeout(r, 1500 * (t + 1)));
      }
    }
  }
  throw last;
}

async function translate(socket, { tr, de, ui }) {
  const use = GEMINI_API_KEY ? viaGemini : anthropic ? viaClaude : null;
  if (!use) return socket.emit('prep:error', msgFor(fail('nokey'), ui));
  tr = String(tr || '').slice(0, 60000); de = String(de || '').slice(0, 60000);
  if (!tr.trim() && !de.trim()) return socket.emit('prep:error', msgFor(fail('notext'), ui));
  let text = '', done = 0;
  const onText = d => {
    if (d === null) { text = ''; done = 0; return; }   // neuer Versuch
    text += d;
    const n = (text.match(/"original"\s*:/g) || []).length;
    if (n !== done) { done = n; socket.emit('prep:progress', n); }
  };
  try {
    const info = await use(tr.trim() ? PROMPT(tr, de) : PROMPT_DE(de), onText);
    const items = parseItems(text);
    if (!items.length) throw fail('nosent');
    console.log(`Übersetzt: ${items.length} Sätze (${info})`);
    socket.emit('prep:done', items);
  } catch (e) {
    console.error('Übersetzen fehlgeschlagen:', e.message);
    const m = e instanceof Anthropic.AuthenticationError ? msgFor(fail('badkey'), ui)
      : e instanceof Anthropic.RateLimitError ? msgFor(fail('overload', 429), ui)
      : e instanceof Anthropic.APIError ? msgFor(fail('other', e.status || '?'), ui)
      : msgFor(e, ui);
    socket.emit('prep:error', m);
  }
}

/* ---------- Echtzeit ---------- */
const okPw = pw => ADMIN_PASSWORD && typeof pw === 'string' &&
  crypto.timingSafeEqual(crypto.createHash('sha256').update(pw).digest(), crypto.createHash('sha256').update(ADMIN_PASSWORD).digest());
const LANGS = ['de', 'en', 'ar', 'ku', 'tr'];
function counts() {
  const c = { n: 0, by: {} };
  for (const l of LANGS) c.by[l] = { n: 0, snd: 0 };
  for (const id of io.sockets.adapter.rooms.get('hoerer') || []) {
    const so = io.sockets.sockets.get(id); if (!so) continue;
    c.n++; const m = c.by[so.data.lang]; if (m) { m.n++; if (so.data.snd) m.snd++; }
  }
  return c;
}
let countT = null;
const countToAdmins = () => { if (!countT) countT = setTimeout(() => { countT = null; io.to('admin').emit('count', counts()); }, 300); };

/* ---------- Ein Strang pro Sprache ----------
   Der Server entscheidet, welcher Satz in welcher Sprache gerade gesprochen wird und seit wann.
   Alle Handys einer Sprache hören denselben Strang; wer dazukommt oder die Sprache wechselt, steigt mitten im Satz ein.
   Regel: ein Satz läuft, höchstens einer wartet; kommt noch einer, wird abgebrochen und zum aktuellen gesprungen. */
const strands = {};
const strandMsg = l => { const x = strands[l]; return { ver: st.ver, lang: l, i: x ? x.i : -1, at: x ? x.at : 0, ms: x ? x.ms : 0, rate: x ? x.rate : 1, now: Date.now() }; };
const strandsToAdmins = () => { const o = {}; for (const l of Object.keys(TTS_LANG)) { const x = strands[l]; o[l] = x && x.i >= 0 ? { i: x.i, rate: x.rate } : null; } io.to('admin').emit('strands', o); };

/* Tempo des Imams mitlernen: Wörter pro Sekunde aus den Sätzen, die er schon fertig gesprochen hat */
let reach = [], imamWps = 2.2;
const nWords = t => String(t || '').split(/\s+/).filter(Boolean).length;
function imamMs(i) {
  const s = st.script[i]; if (!s) return 4000;
  const sec = isAr(s) ? nWords(s.o) / 1.3 + nWords(s.tr) / imamWps : nWords(s.o) / imamWps;
  return Math.max(1500, sec * 1000);
}
function learnPace(from, to, now) {
  if (to === from + 1 && reach[from] && st.script[from] && !isAr(st.script[from])) {
    const d = now - reach[from], w = nWords(st.script[from].o);
    if (d > 1500 && d < 90000 && w >= 3) imamWps = Math.min(4, Math.max(1, imamWps * 0.7 + (w / d * 1000) * 0.3));
  }
  if (to >= 0 && !reach[to]) reach[to] = now;
}
/* Geschwindigkeit für einen Satz: so schnell, dass die Stimme ungefähr mit dem Imam fertig wird (1,0 bis 1,9) */
function pickRate(i, ms) {
  const base = 1, now = Date.now();
  const total = imamMs(i), late = now - (reach[i] || now);
  const avail = Math.max(total - late, total * 0.55, 800);
  let need = ms / avail;
  if (st.a > i) need += 0.15 * (st.a - i);    // Imam ist schon weiter: deutlich zulegen
  const r = Math.min(Math.max(base, need), 1.9);   // bis fast doppelt so schnell, damit die Stimme den Imam nicht verliert
  return Math.round(r * 20) / 20;
}
function strandReset() {
  reach = [];
  for (const l of Object.keys(strands)) { clearTimeout(strands[l].timer); delete strands[l]; }
  for (const l of Object.keys(TTS_LANG)) io.to('l:' + l).emit('strand', strandMsg(l));
  strandsToAdmins();
}
async function strandStart(l, i) {
  const x = strands[l] || (strands[l] = { i: -1, at: 0, ms: 0, pend: null, timer: null, job: 0 });
  clearTimeout(x.timer); x.pend = null;
  const job = ++x.job, ver = st.ver;
  x.loading = true;
  let ms; try { ms = await ttsMs(ttsText(st.script[i], l), l); } catch (e) { console.error(e.message); ms = 0; }
  if (job === x.job) x.loading = false;
  if (job !== x.job || ver !== st.ver || st.phase !== 'live') return;
  if (!ms) { x.i = -1; return strandNext(l); }
  x.rate = pickRate(i, ms); x.i = i; x.at = Date.now(); x.ms = Math.round(ms / x.rate);
  io.to('l:' + l).emit('strand', strandMsg(l)); strandsToAdmins();
  x.timer = setTimeout(() => { x.i = -1; strandNext(l); }, x.ms + 150);
}
function strandNext(l) {
  const x = strands[l]; if (!x) return;
  const p = x.pend; x.pend = null;
  if (p != null && p <= st.a) strandStart(l, p);
  else { io.to('l:' + l).emit('strand', strandMsg(l)); strandsToAdmins(); }
}
function strandSay(i) {
  if (!GOOGLE_TTS_KEY || st.phase !== 'live' || i < 0 || !st.script[i]) return;
  for (const l of Object.keys(TTS_LANG)) {
    if (!ttsText(st.script[i], l).trim()) continue;
    const x = strands[l];
    if (!x || (x.i < 0 && !x.loading)) strandStart(l, i);
    else if (x.pend != null) strandStart(l, i);
    else x.pend = i;
  }
}

io.on('connection', socket => {
  const admin = socket.handshake.auth?.role === 'admin';
  if (admin) {
    if (!okPw(socket.handshake.auth.pw)) { socket.emit('auth', false); socket.disconnect(true); return; }
    socket.join('admin'); socket.emit('auth', true); socket.emit('state', pub()); socket.emit('count', counts());

    socket.on('script', arr => {
      const s = cleanScript(arr); if (!s) return;
      st.script = s; st.ver = Date.now();
      if (st.a >= s.length) st.a = s.length - 1;
      save(); strandReset(); io.emit('state', pub()); warmTts(st.ver);
    });
    socket.on('phase', p => {
      if (!['wait', 'live', 'end'].includes(p)) return;
      st.phase = p;
      if (p === 'live') { st.t0 = Date.now(); st.a = -1; st.frac = 0; }
      save(); strandReset(); io.emit('pos', pos());
    });
    socket.on('pos', d => {
      if (!d || st.phase !== 'live') return;
      const a = Math.max(-1, Math.min(st.script.length - 1, Math.trunc(Number(d.a))));
      const frac = Math.max(0, Math.min(1, Number(d.frac) || 0));
      if (Number.isNaN(a)) return;
      const moved = a !== st.a;
      if (moved) learnPace(st.a, a, Date.now());
      st.a = a; st.frac = frac; io.emit('pos', pos());
      if (moved) strandSay(a);
      clearTimeout(socket.saveT); socket.saveT = setTimeout(save, 2000);
    });
    socket.on('prep', d => translate(socket, d || {}));
  } else {
    const preview = socket.handshake.auth?.role === 'preview';   // Handy-Vorschau im Steuerpult: zählt nicht mit
    socket.data.lang = 'de'; socket.data.snd = false;
    if (!preview) socket.join('hoerer');
    socket.emit('state', pub()); countToAdmins();
    socket.on('hello', () => { socket.emit('state', pub()); if (TTS_LANG[socket.data.lang]) socket.emit('strand', strandMsg(socket.data.lang)); });
    /* Handy meldet Sprache und Ton: zählen und an den passenden Strang hängen */
    socket.on('me', d => {
      const lang = LANGS.includes(d && d.lang) ? d.lang : 'de', snd = !!(d && d.snd);
      if (lang !== socket.data.lang) socket.leave('l:' + socket.data.lang);
      socket.data.lang = lang; socket.data.snd = snd; socket.join('l:' + lang);
      if (TTS_LANG[lang]) socket.emit('strand', strandMsg(lang));
      countToAdmins();
    });
    socket.on('disconnect', countToAdmins);
  }
});

server.listen(PORT, () => console.log(`Hutba Live läuft auf http://localhost:${PORT}  (Zuhörer: /live, Steuerpult: /admin) · Version ${VERSION}`));
