// CHITRAGUPT's ledger: boons, pages, scars, latched progress, and the world as you left it.
// One save slot in localStorage: there is no reloading your way out of a scar.

// Debug jumps (?stanza=...) keep their own slot so they never touch a real journey.
const KEY = 'the-fourth-boon/ledger' + (/[?&]stanza=/.test(globalThis.location?.search || '') ? '/debug' : '');
const fresh = () => ({ scars: [], scarNotes: [], boons: 0, pages: [], nodes: {}, engineStored: 0, position: null, yaw: 0, flags: [], scene: '', ending: '' });

let D = null;
const listeners = [];

function load() {
  if (D) return D;
  try { D = JSON.parse(globalThis.localStorage?.getItem(KEY) || 'null'); } catch { D = null; }
  return (D = Object.assign(fresh(), D || {}));
}
function save(notify = true) {
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(D)); } catch (e) { console.warn('Ledger could not be written', e); }
  if (notify) listeners.forEach((f) => f());
}

export const Ledger = {
  get d() { return load(); },
  onChange(f) { listeners.push(f); },
  get boons() { return load().boons; },
  get scarNotes() { return load().scarNotes; },
  get pages() { return load().pages; },
  get scene() { return load().scene; },
  get ending() { return load().ending; },
  get hasJourney() { return !!load().scene; },
  hasScar: (id) => load().scars.includes(id),
  hasFlag: (id) => load().flags.includes(id),
  setFlag(id) { if (this.hasFlag(id)) return; D.flags.push(id); save(); },
  recordScar(id, note) { if (this.hasScar(id)) return; D.scars.push(id); D.scarNotes.push(note); save(); },
  grantBoon(n, page) { if (load().boons >= n) return; D.boons = n; if (page) D.pages.push(page); save(); },
  setEnding(e) { load().ending = e; save(); },
  enterScene(scene) {
    if (load().scene === scene) return;
    Object.assign(D, { scene, nodes: {}, engineStored: 0, position: null });
    save(false);
  },
  saveWorld(nodes, engineStored, position, yaw) {
    Object.assign(load(), { nodes, engineStored, position, yaw });
    save(false);
  },
  erase() { D = fresh(); try { globalThis.localStorage?.removeItem(KEY); } catch {} listeners.forEach((f) => f()); },
};
