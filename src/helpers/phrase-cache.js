// The sound of the fixed lines, kept in this browser so they start at once on the next visit.
// Answers are never kept here: they come from notes.
const PREFIX = "margin-voice-";
const address = id => "/margin-voice/" + id;

/** What `getVersion` returns changes when the voice or the lines do; what was kept for another one is removed. */
export function createPhraseCache(getVersion) {
  let opening;
  const open = version => opening ??= (async () => {
    const names = await window.caches.keys();
    await Promise.all(names.filter(name => name.startsWith(PREFIX) && name !== PREFIX + version).map(name => window.caches.delete(name)));
    return window.caches.open(PREFIX + version);
  })();
  const quietly = async work => {
    const version = getVersion();
    if (!window.caches || typeof version !== "string" || !/^[\w-]{1,40}$/.test(version)) return null;
    // Storage can be blocked or full. The line is then fetched.
    try { return await work(await open(version)); } catch { return null; }
  };
  return {
    load: id => quietly(async kept => (await (await kept.match(address(id)))?.blob()) ?? null),
    save: (id, blob) => quietly(kept => kept.put(address(id), new Response(blob, { headers: { "Content-Type": blob.type } }))),
    drop: id => quietly(kept => kept.delete(address(id))),
  };
}
