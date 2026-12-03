// CHITRAGUPT speaks rarely, one line at a time. Lines queue; actions can wait for silence.
// Also the bus: game logic calls these hooks, main.js wires them to audio and the HUD (no-ops when headless).

export const bus = {
  play(kind) {},          // sfx: 'creak' | 'hiss' | 'clank' | 'door' | 'crack'
  phrase() {},            // the bansuri, at mythic beats
  title(title, sub, seconds) {},
  fadeOutThen(seconds, fn) { fn(); },
  credits(text, seconds) {},
  next() {},              // go to the next scene in the flow
  toTitle() {},
};

const queue = [];
let current = null, remaining = 0, gap = 0;
export const voice = { alpha: 0 };

export function say(english, sanskrit = null) {
  if (!english && !sanskrit) return;
  queue.push({ english, sanskrit });
}
export const whenQuiet = (fn) => queue.push({ after: fn });
// "a | b | c" becomes three lines; the Sanskrit (if any) goes with the first.
export function sayLines(text, sanskrit = null) {
  (text || '').split('|').forEach((l, i) => say(l.trim(), i === 0 ? sanskrit : null));
}
export function clearVoice() { queue.length = 0; current = null; voice.alpha = 0; gap = 0; }
export const speaking = () => current;
export const quiet = () => !current && queue.length === 0;

export function updateVoice(dt) {
  if (current) {
    remaining -= dt;
    voice.alpha = Math.max(0, Math.min(1, Math.min(voice.alpha + dt * 2, remaining * 1.5)));
    if (remaining <= 0) { current = null; gap = 0.9; }
    return;
  }
  voice.alpha = 0;
  if (gap > 0) { gap -= dt; return; }
  const next = queue.shift();
  if (!next) return;
  if (next.after) { next.after(); return; }
  current = next;
  remaining = 2.5 + ((next.english || '').length + (next.sanskrit || '').length) * 0.065;
}
