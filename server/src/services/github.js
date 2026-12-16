// GitHub REST API + raw.githubusercontent.com access. No git clone, no disk writes.
const API = 'https://api.github.com';

export class GithubError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'GithubError';
    this.status = status;
  }
}

function authHeaders() {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'codebase-onboarding-explainer',
  };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return headers;
}

/** Accepts full URLs, "owner/repo" and URLs with .git or trailing slashes. */
export function parseRepoUrl(input) {
  if (typeof input !== 'string') return null;
  const cleaned = input.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  const full = cleaned.match(
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/i
  );
  const short = cleaned.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  const match = full || short;
  if (!match) return null;
  return { owner: match[1], repo: match[2] };
}

async function gh(path) {
  const res = await fetch(`${API}${path}`, { headers: authHeaders() });
  if (!res.ok) {
    if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
      throw new GithubError(
        'GitHub API rate limit reached. Add GITHUB_TOKEN to raise the limit to 5000 requests per hour.',
        429
      );
    }
    if (res.status === 404) {
      throw new GithubError('Repository not found. Check the URL and make sure the repo is public.', 404);
    }
    throw new GithubError(`GitHub API error (${res.status}).`, res.status);
  }
  return res.json();
}

export async function getRepoMeta(owner, repo) {
  return gh(`/repos/${owner}/${repo}`);
}

/** One recursive request returns every path, size and blob sha. */
export async function getTree(owner, repo, branch) {
  const data = await gh(`/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
  return {
    truncated: Boolean(data.truncated),
    entries: (data.tree || []).filter((node) => node.type === 'blob'),
  };
}

/**
 * Streams raw text straight from raw.githubusercontent.com. Returns null on 404.
 * The ref must be a branch or commit name - blob SHAs are not accepted by the raw host.
 */
export async function getRawFile(owner, repo, ref, filePath) {
  const encodedPath = filePath.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(
    `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(ref)}/${encodedPath}`,
    {
      headers: { 'User-Agent': 'codebase-onboarding-explainer' },
    }
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new GithubError(`Raw fetch failed for ${filePath} (${res.status}).`, res.status);
  return res.text();
}
