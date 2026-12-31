// Accepts a YouTube or Spotify link and keeps only its type and id, so no other address can be embedded.
export function parseSong(text) {
  let u;
  try { u = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  const parts = u.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be' || host === 'youtube.com') {
    const id = host === 'youtu.be' ? parts[0]
      : ['shorts', 'embed', 'live'].includes(parts[0]) ? parts[1] : u.searchParams.get('v');
    return /^[\w-]{11}$/.test(id ?? '') ? { kind: 'youtube', id } : null;
  }
  if (host === 'open.spotify.com') {
    const found = u.pathname.match(/\/(track|album|playlist)\/([A-Za-z0-9]{22})(?:\/|$)/);
    return found ? { kind: 'spotify', id: `${found[1]}/${found[2]}` } : null;
  }
  return null;
}

export const songLink = (song) => (!song ? '' : song.kind === 'youtube' ? `https://youtu.be/${song.id}` : `https://open.spotify.com/${song.id}`);
