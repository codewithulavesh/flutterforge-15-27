'use strict';
const REPOSITORY = 'codewithulavesh/flutterforge-15-27';
function newerVersion(candidate, current) {
  const parse = value => /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(value)?.slice(1).map(Number);
  const next = parse(candidate); const installed = parse(current);
  if (!next || !installed) return false;
  for (let i = 0; i < 3; i++) { if (next[i] !== installed[i]) return next[i] > installed[i]; }
  return false;
}
function releaseUpdate(release, current, platform, arch) {
  if (!release || release.draft || release.prerelease || !newerVersion(release.tag_name, current)) return null;
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const compatible = assets.some(asset => {
    const name = typeof asset.name === 'string' ? asset.name.toLowerCase() : '';
    if (platform === 'darwin') return name.endsWith('.dmg') && (name.includes(arch) || name.includes('universal'));
    if (platform === 'win32') return arch === 'x64' && name.endsWith('.exe');
    return false;
  });
  if (!compatible) return null;
  return { version: release.tag_name.replace(/^v/, ''), url: `https://github.com/${REPOSITORY}/releases/tag/${encodeURIComponent(release.tag_name)}` };
}
function createUpdateChecker({ current, platform, arch, fetchImpl = fetch }) {
  let checkedAt = 0; let cached = null; let pending;
  return () => {
    if (pending) return pending;
    if (Date.now() - checkedAt < 15 * 60 * 1000) return Promise.resolve(cached);
    pending = (async () => {
      try {
        const response = await fetchImpl(`https://api.github.com/repos/${REPOSITORY}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(8000) });
        if (response.status === 404) cached = null;
        else if (response.ok) cached = releaseUpdate(await response.json(), current, platform, arch);
        checkedAt = Date.now();
        return cached;
      } catch { checkedAt = Date.now(); return cached; }
      finally { pending = null; }
    })();
    return pending;
  };
}
module.exports = { newerVersion, releaseUpdate, createUpdateChecker };
