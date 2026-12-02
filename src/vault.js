/* ===== Money Map: passphrase-encrypted backups (pure functions, no DOM) =====
   A backup file can be locked with a passphrase so it is safe to keep on Google Drive or send to yourself.
   AES-256-GCM, key derived from the passphrase with PBKDF2-SHA256. Uses WebCrypto (browsers, Node 20+). */
const VAULT = (() => {
  const ITER = 600000;            // PBKDF2 rounds (OWASP 2023 guidance for SHA-256); about a second on a phone
  const FORMAT = 'money-map-encrypted';
  const cr = () => globalThis.crypto;
  const b64 = u8 => { let s = ''; for(let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0));

  async function keyFrom(pass, salt, iter){
    const base = await cr().subtle.importKey('raw', new TextEncoder().encode(pass.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
    return cr().subtle.deriveKey({name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter}, base, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
  }
  // true for a parsed backup file that is locked
  function isLocked(obj){ return !!obj && typeof obj === 'object' && obj.format === FORMAT; }

  // text → the JSON text of a locked file
  async function lock(text, pass, opts){
    if(!pass) throw new Error('A passphrase is needed');
    const iter = (opts && opts.iter) || ITER;
    const salt = cr().getRandomValues(new Uint8Array(16)), iv = cr().getRandomValues(new Uint8Array(12));
    const key = await keyFrom(pass, salt, iter);
    const ct = new Uint8Array(await cr().subtle.encrypt({name: 'AES-GCM', iv}, key, new TextEncoder().encode(text)));
    return JSON.stringify({format: FORMAT, v: 1, kdf: 'PBKDF2-SHA256', iter, cipher: 'AES-256-GCM',
      salt: b64(salt), iv: b64(iv), data: b64(ct), savedAt: new Date().toISOString()});
  }

  // parsed locked file → the original text. Throws {code:'wrong'} for a wrong passphrase or a damaged file.
  async function unlock(obj, pass){
    if(!isLocked(obj)) throw new Error('Not a locked Money Map backup');
    if(obj.v !== 1) throw Object.assign(new Error('This backup was made by a newer version of Money Map. Update the app and try again.'), {code: 'version'});
    try{
      const key = await keyFrom(pass || '', unb64(obj.salt), obj.iter);
      const pt = await cr().subtle.decrypt({name: 'AES-GCM', iv: unb64(obj.iv)}, key, unb64(obj.data));
      return new TextDecoder().decode(pt);
    }catch(e){ throw Object.assign(new Error('That passphrase didn’t work.'), {code: 'wrong'}); }
  }

  return {ITER, FORMAT, isLocked, lock, unlock};
})();
if(typeof module !== 'undefined') module.exports = VAULT;
