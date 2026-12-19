// lib/coverFill.ts
//
// "Fill Missing Cover Photos" (Settings > Data). Covers can end up
// missing for reasons that are hard to pin down after the fact - moving
// between the UAT and Store apps, an older cross-install restore, or a
// backup whose photo files were already gone - and a backup file can't
// bring back a photo that isn't in it. This goes and gets them again
// from the same public sources the add-entry lookups already use, using
// whatever each entry still carries to find itself again:
//
//   Movies / TV / Anime (TMDb) - the stored tmdbId, straight to that
//     exact title's poster; falls back to a title search when there's
//     no id (Jikan-sourced anime, or entries typed by hand).
//   Books / Comics - the stored ISBN (Open Library cover, then Google
//     Books), then a title + author search when there's no ISBN.
//   Vinyl / CD - Discogs title search on artist + title.
//   Tabletop Games - BoardGameGeek exact-title search, then that game's
//     image.
//
// Only entries with NO cover are touched, and a found cover is only ever
// written into an entry that still has none by the time it's saved - so
// this can never replace a photo someone took or picked themselves.
// Anything that can't be matched confidently (a title with no similar
// result) is left alone rather than guessed at - a wrong cover is worse
// than a placeholder.
//
// Runs one entry at a time with small pauses, partly because several of
// these services rate-limit (Discogs, Jikan, BGG) and partly because
// there's no reason to hammer them for a one-off repair.

import { downloadRemoteCover } from './coverStorage';
import { TMDB_READ_ACCESS_TOKEN } from './config';
import { getEntriesMissingCovers, applyFilledCovers, repairBrokenCoverReferences } from './storage';
import { tmdbSearchMovies } from './movieLookup';
import { tmdbSearchTVShows } from './tvLookup';
import { searchJikanAnime } from './jikanLookup';
import { runIsbnLookup } from './isbnLookup';
import { searchBooksByTitle } from './titleSearch';
import { searchDiscogsByTitle } from './discogsLookup';
import { searchBggByTitle, fetchBggGameDetails } from './bggLookup';
import { isNetworkError } from './networkError';

export interface FillProgress {
  done: number;
  total: number;
  label: string; // e.g. "Movies"
}

export interface FillResult {
  total: number; // entries that needed a cover
  filled: Record<string, number>; // by category
  notFound: Record<string, number>; // by category - no confident match, left as-is
  cancelled: boolean;
  networkProblem: boolean; // stopped early because the network was unreachable
}

interface Options {
  onProgress?: (p: FillProgress) => void;
  shouldCancel?: () => boolean;
}

const LABELS: Record<string, string> = {
  books: 'Books',
  comics: 'Comics/Manga',
  movies: 'Movies',
  tvshows: 'TV Shows',
  anime: 'Anime',
  vinyl: 'Vinyl/CD',
  tabletop: 'Tabletop Games',
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Pause after each entry, per category - tuned to each service's limits.
const DELAY_MS: Record<string, number> = {
  books: 300,
  comics: 300,
  movies: 200,
  tvshows: 200,
  anime: 450, // Jikan allows ~3 requests/second
  vinyl: 1100, // Discogs allows ~60 requests/minute
  tabletop: 1100, // BGG is the strictest of the lot
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** True when two titles are the same thing for our purposes: identical
 * once punctuation/case is stripped, or one contains the other ("Dune" vs
 * "Dune (Deluxe Edition)"). Deliberately loose enough for edition
 * suffixes, strict enough not to accept an unrelated top search hit. */
function similar(a: string, b: string): boolean {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  return x === y || x.includes(y) || y.includes(x);
}

async function tmdbPosterById(kind: 'movie' | 'tv', id: number): Promise<string | null> {
  if (!TMDB_READ_ACCESS_TOKEN) return null;
  const res = await fetch(`https://api.themoviedb.org/3/${kind}/${id}`, {
    headers: { Authorization: `Bearer ${TMDB_READ_ACCESS_TOKEN}`, accept: 'application/json' },
  });
  if (!res.ok) return null;
  const json = await res.json();
  return json?.poster_path ? `https://image.tmdb.org/t/p/w500${json.poster_path}` : null;
}

/** Finds candidate cover URLs (not the downloaded files - the caller
 * downloads the first one that works) for one entry, best first, or an
 * empty list when nothing confident turns up. Throws only on
 * a network failure so the run can tell "no match" from "no connection". */
async function findCoverUrl(category: string, item: any): Promise<string[]> {
  const title: string = (item.title ?? '').toString();
  if (!title.trim()) return [];

  if (category === 'movies') {
    if (item.tmdbId) {
      const byId = await tmdbPosterById('movie', item.tmdbId);
      if (byId) return [byId];
    }
    const results = await tmdbSearchMovies(title, 5);
    const hit = results.find((r) => r.coverUrl && r.title && similar(r.title, title))?.coverUrl;
    return hit ? [hit] : [];
  }

  if (category === 'tvshows' || category === 'anime') {
    if (item.tmdbId) {
      const byId = await tmdbPosterById('tv', item.tmdbId);
      if (byId) return [byId];
    }
    const tmdb = await tmdbSearchTVShows(title, 5);
    const hit = tmdb.find((r) => r.coverUrl && r.title && similar(r.title, title))?.coverUrl;
    if (hit) return [hit];
    if (category === 'anime') {
      await sleep(400);
      const jikan = await searchJikanAnime(title, 5);
      const jikanHit = jikan.find((r) => r.coverUrl && similar(r.title, title))?.coverUrl;
      return jikanHit ? [jikanHit] : [];
    }
    return [];
  }

  if (category === 'books' || category === 'comics') {
    const digits = (item.isbn ?? '').toString().replace(/[^0-9Xx]/g, '');
    if (digits.length >= 10) {
      // Open Library's cover-by-ISBN URL 404s (default=false) rather than
      // serving a blank image when it has none, so a failed download of
      // it just means "nothing there" - and it's listed last so the
      // richer Google Books / Open Library lookup gets first try.
      const candidates: string[] = [];
      const lookup = await runIsbnLookup(digits, []);
      if (lookup?.coverUrl) candidates.push(lookup.coverUrl);
      candidates.push(`https://covers.openlibrary.org/b/isbn/${digits}-L.jpg?default=false`);
      return candidates;
    }
    const query = `${title} ${item.author ?? ''}`.trim();
    const results = await searchBooksByTitle(query, [], 5);
    const hit = results.find((r) => r.coverUrl && similar(r.title, title))?.coverUrl;
    return hit ? [hit] : [];
  }

  if (category === 'vinyl') {
    const query = `${item.artist ?? ''} - ${title}`.trim();
    const results = await searchDiscogsByTitle(query);
    const hit = results.find((r) => r.coverUrl && similar(r.title, title))?.coverUrl;
    return hit ? [hit] : [];
  }

  if (category === 'tabletop') {
    const results = await searchBggByTitle(title);
    const match = results.find((r) => similar(r.title, title));
    if (!match) return [];
    await sleep(600);
    const details = await fetchBggGameDetails(match.bggId);
    return details.coverUrl ? [details.coverUrl] : [];
  }

  return [];
}

export async function fillMissingCovers(options: Options = {}): Promise<FillResult> {
  const { onProgress, shouldCancel } = options;

  // Clear references to photo files that no longer exist first, so those
  // entries count as "missing" too and get refilled in the same pass.
  await repairBrokenCoverReferences();

  const groups = await getEntriesMissingCovers();
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const result: FillResult = { total, filled: {}, notFound: {}, cancelled: false, networkProblem: false };

  let done = 0;
  let consecutiveNetworkErrors = 0;

  for (const { category, items } of groups) {
    const found: Record<string, string> = {};
    for (const item of items) {
      if (shouldCancel?.()) {
        result.cancelled = true;
        break;
      }
      onProgress?.({ done, total, label: LABELS[category] ?? category });

      try {
        const urls = await findCoverUrl(category, item);
        let saved: string | null = null;
        for (const url of urls) {
          saved = await downloadRemoteCover(category, item.id, url);
          if (saved) break;
        }
        if (saved) {
          found[item.id] = saved;
          result.filled[category] = (result.filled[category] ?? 0) + 1;
        } else {
          result.notFound[category] = (result.notFound[category] ?? 0) + 1;
        }
        consecutiveNetworkErrors = 0;
      } catch (err) {
        console.warn('Media Base: cover fill failed for', category, item.title, err);
        if (isNetworkError(err) || (err as any)?.name === 'NetworkUnavailableError') {
          consecutiveNetworkErrors += 1;
          if (consecutiveNetworkErrors >= 3) {
            result.networkProblem = true;
            break;
          }
        }
        result.notFound[category] = (result.notFound[category] ?? 0) + 1;
      }

      done += 1;
      // Save as we go in small batches so an interruption (app closed,
      // phone locked) doesn't throw away everything already downloaded.
      if (Object.keys(found).length >= 10) {
        await applyFilledCovers(category, found);
        for (const id of Object.keys(found)) delete found[id];
      }
      await sleep(DELAY_MS[category] ?? 300);
    }
    if (Object.keys(found).length > 0) await applyFilledCovers(category, found);
    if (result.cancelled || result.networkProblem) break;
  }

  onProgress?.({ done, total, label: '' });
  return result;
}
