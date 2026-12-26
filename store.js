/* Reads and writes JSON files in the private repo jamesnark/my-data.
   The access key is never in this code. It is pasted once per device and kept in that browser. */
(function () {
  const API = 'https://api.github.com/repos/jamesnark/my-data';
  const KEY = 'mydata.key';
  const get = () => { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } };
  const fail = (code) => Object.assign(new Error(code), { code });

  // A setup link carries the key after the #, which browsers never send to a server.
  const m = location.hash.match(/^#key=([\w-]+)$/);
  if (m) {
    try { localStorage.setItem(KEY, m[1]); } catch (e) {}
    history.replaceState(null, '', location.pathname + location.search);
  }

  async function call(path, opts, key) {
    let r;
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 25000);
    try {
      r = await fetch(API + path, Object.assign({ cache: 'no-store', signal: stop.signal }, opts, {
        headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + (key || get()) }
      }));
    } catch (e) { throw fail('offline'); }
    finally { clearTimeout(timer); }
    if (r.status === 401) throw fail('badkey');
    return r;
  }
  const dec = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0)));
  function enc(text) {
    const b = new TextEncoder().encode(text);
    let s = '';
    for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
    return btoa(s);
  }

  async function check(key) {
    const r = await call('', {}, key);
    if (!r.ok) throw fail(r.status === 404 ? 'badkey' : 'server');
  }
  async function read(path) {
    if (!get()) throw fail('nokey');
    const r = await call('/contents/' + path);
    if (r.status === 404) { await check(); return { data: null, sha: null }; }
    if (!r.ok) throw fail('server');
    const j = await r.json();
    return { data: JSON.parse(dec(j.content)), sha: j.sha };
  }
  // change(remote) returns the new contents, or null when there is nothing to write.
  // If another device saved in between, GitHub refuses the write and we redo it on the newer copy.
  async function update(path, change, message) {
    for (let i = 0; i < 5; i++) {
      const cur = await read(path);
      const next = change(cur.data);
      if (next == null) return cur.data;
      const body = { message, content: enc(JSON.stringify(next, null, 1)) };
      if (cur.sha) body.sha = cur.sha;
      const r = await call('/contents/' + path, { method: 'PUT', body: JSON.stringify(body) });
      if (r.ok) return next;
      if (r.status !== 409 && r.status !== 422) throw fail(r.status === 403 || r.status === 404 ? 'readonly' : 'server');
      await new Promise(done => setTimeout(done, 300 * (i + 1) + Math.random() * 300));
    }
    throw fail('server');
  }

  window.PrivateData = {
    hasKey: () => !!get(),
    async connect(key) {
      key = String(key).trim().replace(/^.*#key=/, '');
      if (!/^[\w-]{10,}$/.test(key)) throw fail('badkey');
      await check(key);
      localStorage.setItem(KEY, key);
    },
    disconnect: () => localStorage.removeItem(KEY),
    setupLink: () => location.origin + location.pathname + '#key=' + get(),
    read, update,
    explain: (e) => ({
      nokey: 'This device is not connected yet.',
      badkey: 'That key did not work. It may be mistyped, expired or deleted.',
      readonly: 'That key can read but not save. It needs Contents: Read and write.',
      offline: 'No connection. Changes are saved here and will sync later.'
    })[e && e.code] || 'GitHub had a problem. It will try again shortly.'
  };
})();
