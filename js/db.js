/* Hoops Lab Live — offline storage (IndexedDB). Every tap is one put() in its own transaction. */
(function (root) {
  'use strict';
  const DB_NAME = 'hoopslab-live', VERSION = 1;
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, VERSION);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('teams')) db.createObjectStore('teams', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('games')) db.createObjectStore('games', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('events')) { const s = db.createObjectStore('events', { keyPath: 'id' }); s.createIndex('game', 'gameId'); }
        if (!db.objectStoreNames.contains('backups')) db.createObjectStore('backups', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  function tx(store, mode, fn) {
    return open().then(db => new Promise((res, rej) => {
      const t = db.transaction(store, mode), s = t.objectStore(store);
      let out; const r = fn(s);
      if (r && 'onsuccess' in r) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('aborted'));
    }));
  }
  const put = (store, v) => tx(store, 'readwrite', s => s.put(v));
  const del = (store, k) => tx(store, 'readwrite', s => s.delete(k));
  const get = (store, k) => tx(store, 'readonly', s => s.get(k));
  const all = store => tx(store, 'readonly', s => s.getAll());
  /* plays come back in their saved order. Games saved before v1.4 stored free-throw results in the
     same field as the order number, which broke the order after a free throw; those games are put
     back in the order the plays were tapped (each play's save time) and re-saved once. */
  async function eventsFor(gameId) {
    const list = (await tx('events', 'readonly', s => s.index('game').getAll(gameId))) || [];
    const ok = e => typeof e.seq === 'number' && isFinite(e.seq);
    if (list.every(ok) && !list.some(e => e.k === 'ft' && !Array.isArray(e.fts))) return list.sort((a, b) => a.seq - b.seq);
    const order = list.slice().sort((a, b) => (a.at || 0) - (b.at || 0) || (ok(a) && ok(b) ? a.seq - b.seq : 0) || String(a.id).localeCompare(String(b.id)));
    order.forEach((e, i) => { if (e.k === 'ft' && !Array.isArray(e.fts)) e.fts = Array.isArray(e.seq) ? e.seq : []; e.seq = i + 1; });
    for (const e of order) await put('events', e);
    return order;
  }
  async function deleteGame(gameId) {
    const evs = await eventsFor(gameId);
    await open().then(db => new Promise((res, rej) => {
      const t = db.transaction(['events', 'games'], 'readwrite');
      evs.forEach(e => t.objectStore('events').delete(e.id));
      t.objectStore('games').delete(gameId);
      t.oncomplete = res; t.onerror = () => rej(t.error);
    }));
  }
  async function exportAll() {
    return { format: 'hoopslab-live/1', exported: new Date().toISOString(), teams: await all('teams'), games: await all('games'), events: await all('events') };
  }
  async function importAll(data, replace) {
    if (!data || data.format !== 'hoopslab-live/1') throw new Error('Not a Hoops Lab Live backup file');
    const db = await open();
    await new Promise((res, rej) => {
      const t = db.transaction(['teams', 'games', 'events'], 'readwrite');
      if (replace) ['teams', 'games', 'events'].forEach(s => t.objectStore(s).clear());
      data.teams.forEach(v => t.objectStore('teams').put(v));
      data.games.forEach(v => t.objectStore('games').put(v));
      data.events.forEach(v => t.objectStore('events').put(v));
      t.oncomplete = res; t.onerror = () => rej(t.error);
    });
  }
  async function snapshot(reason) { // local backup copy kept on the iPad (last 10)
    const data = await exportAll();
    const id = 'b' + Date.now();
    await put('backups', { id, at: new Date().toISOString(), reason, data });
    const list = (await all('backups')).sort((a, b) => a.id.localeCompare(b.id));
    for (const b of list.slice(0, Math.max(0, list.length - 10))) await del('backups', b.id);
    return id;
  }
  async function persist() {
    try {
      if (!navigator.storage || !navigator.storage.persist) return 'unsupported';
      if (await navigator.storage.persisted()) return 'granted';
      return (await navigator.storage.persist()) ? 'granted' : 'denied';
    } catch (e) { return 'unsupported'; }
  }
  root.HLDB = { open, put, del, get, all, eventsFor, deleteGame, exportAll, importAll, snapshot, persist };
})(window);
