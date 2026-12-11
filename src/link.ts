/**
 * Public Covenant page links. Hash based so the static GitHub Pages build
 * needs no router and no backend: opening the link selects that token.
 * Accepted forms:
 *   #covenant/token=0x..&curve=0x..&config=186
 *   #covenant?token=0x..&curve=0x..&config=186
 *   #?token=0x..&curve=0x..&config=186
 *   ?token=0x..&curve=0x..&config=186   (query string)
 */

export type CovenantLink = { token: string; curve: string; configId: string };

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export function buildCovenantUrl(base: string, link: CovenantLink): string {
  const clean = base.replace(/[#?].*$/, '');
  const params = new URLSearchParams({ token: link.token, curve: link.curve, config: link.configId });
  return `${clean}#covenant/${params.toString()}`;
}

export function parseCovenantLink(hash: string, search = ''): CovenantLink | null {
  const candidates: string[] = [];
  const h = (hash || '').replace(/^#/, '');
  if (h.startsWith('covenant/')) candidates.push(h.slice('covenant/'.length));
  else if (h.startsWith('covenant?')) candidates.push(h.slice('covenant?'.length));
  else if (h.startsWith('?')) candidates.push(h.slice(1));
  if (search) candidates.push(search.replace(/^\?/, ''));
  for (const candidate of candidates) {
    const params = new URLSearchParams(candidate);
    const token = params.get('token') ?? '';
    const curve = params.get('curve') ?? '';
    const configId = params.get('config') ?? '';
    if (!ADDRESS.test(token) || !ADDRESS.test(curve)) continue;
    if (configId && !/^\d+$/.test(configId)) continue;
    return { token, curve, configId };
  }
  return null;
}
