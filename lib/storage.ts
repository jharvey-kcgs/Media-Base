// lib/storage.ts

import AsyncStorage from '@react-native-async-storage/async-storage';
import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';
import * as FileSystem from 'expo-file-system/legacy';
import { AppSettings, DEFAULT_SETTINGS, Book, Comic, Movie, TVShow, Anime, VinylCD, TabletopGame } from '../types/models';
import { deleteCover, deleteAllCovers, getCoverUri, ensureCoverDirExists } from './coverStorage';

const KEYS = {
  settings: 'mediabase:settings',
  books: 'mediabase:books',
  comics: 'mediabase:comics',
  movies: 'mediabase:movies',
  tvShows: 'mediabase:tvShows',
  anime: 'mediabase:anime',
  vinyl: 'mediabase:vinyl',
  tabletop: 'mediabase:tabletop',
  dailyPicks: 'mediabase:dailyPicks',
};

// Exported so a screen can pre-generate an id when the Add form opens -
// needed so a cover photo picked/taken *before* the entry is first saved
// still has a real, final id to be stored under from the start, rather
// than needing to move the file once a real id exists.
export const newId = () => uuidv4();

async function getAll<T>(key: string): Promise<T[]> {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch (err) {
    console.warn(`Media Base: corrupted data at "${key}", showing empty instead of crashing.`, err);
    return [];
  }
}

async function saveAll<T>(key: string, items: T[]): Promise<void> {
  await AsyncStorage.setItem(key, JSON.stringify(items));
}

// --- Settings ---

export async function getSettings(): Promise<AppSettings> {
  const raw = await AsyncStorage.getItem(KEYS.settings);
  if (!raw) return DEFAULT_SETTINGS;
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await AsyncStorage.setItem(KEYS.settings, JSON.stringify(settings));
}

// --- Books ---

export async function getBooks(): Promise<Book[]> {
  const raw = await getAll<any>(KEYS.books);
  // Migrates anything saved before genres became an array (genre: string ->
  // genres: string[]) - old data still loads correctly instead of breaking.
  return raw.map((b) => (Array.isArray(b.genres) ? (b as Book) : { ...b, genres: b.genre ? [b.genre] : [] }));
}

export async function addBook(input: Omit<Book, 'id' | 'createdAt'>, id?: string): Promise<Book> {
  const books = await getBooks();
  const book: Book = { ...input, id: id ?? newId(), createdAt: new Date().toISOString() };
  await saveAll(KEYS.books, [...books, book]);
  return book;
}

export async function updateBook(id: string, updates: Partial<Book>): Promise<void> {
  const books = await getBooks();
  const next = books.map((b) => (b.id === id ? { ...b, ...updates } : b));
  await saveAll(KEYS.books, next);
}

export async function deleteBook(id: string): Promise<void> {
  const books = await getBooks();
  await saveAll(
    KEYS.books,
    books.filter((b) => b.id !== id),
  );
  await deleteCover('books', id);
}

export async function deleteBooks(ids: string[]): Promise<void> {
  const books = await getBooks();
  const idSet = new Set(ids);
  await saveAll(
    KEYS.books,
    books.filter((b) => !idSet.has(b.id)),
  );
  await Promise.all(ids.map((id) => deleteCover('books', id)));
}

// --- Comics/Manga ---

export async function getComics(): Promise<Comic[]> {
  const raw = await getAll<any>(KEYS.comics);
  // Same migration safety net as getBooks(), in case this shape ever
  // changes the way Book's genre field once did.
  return raw.map((c) => (Array.isArray(c.genres) ? (c as Comic) : { ...c, genres: c.genre ? [c.genre] : [] }));
}

export async function addComic(input: Omit<Comic, 'id' | 'createdAt'>, id?: string): Promise<Comic> {
  const comics = await getComics();
  const comic: Comic = { ...input, id: id ?? newId(), createdAt: new Date().toISOString() };
  await saveAll(KEYS.comics, [...comics, comic]);
  return comic;
}

export async function updateComic(id: string, updates: Partial<Comic>): Promise<void> {
  const comics = await getComics();
  const next = comics.map((c) => (c.id === id ? { ...c, ...updates } : c));
  await saveAll(KEYS.comics, next);
}

export async function deleteComic(id: string): Promise<void> {
  const comics = await getComics();
  await saveAll(
    KEYS.comics,
    comics.filter((c) => c.id !== id),
  );
  await deleteCover('comics', id);
}

export async function deleteComics(ids: string[]): Promise<void> {
  const comics = await getComics();
  const idSet = new Set(ids);
  await saveAll(
    KEYS.comics,
    comics.filter((c) => !idSet.has(c.id)),
  );
  await Promise.all(ids.map((id) => deleteCover('comics', id)));
}

// --- Movies ---

export async function getMovies(): Promise<Movie[]> {
  return getAll<Movie>(KEYS.movies);
}

export async function addMovie(input: Omit<Movie, 'id' | 'createdAt'>, id?: string): Promise<Movie> {
  const movies = await getMovies();
  const movie: Movie = { ...input, id: id ?? newId(), createdAt: new Date().toISOString() };
  await saveAll(KEYS.movies, [...movies, movie]);
  return movie;
}

export async function updateMovie(id: string, updates: Partial<Movie>): Promise<void> {
  const movies = await getMovies();
  const next = movies.map((m) => (m.id === id ? { ...m, ...updates } : m));
  await saveAll(KEYS.movies, next);
}

export async function deleteMovie(id: string): Promise<void> {
  const movies = await getMovies();
  await saveAll(
    KEYS.movies,
    movies.filter((m) => m.id !== id),
  );
  await deleteCover('movies', id);
}

export async function deleteMovies(ids: string[]): Promise<void> {
  const movies = await getMovies();
  const idSet = new Set(ids);
  await saveAll(
    KEYS.movies,
    movies.filter((m) => !idSet.has(m.id)),
  );
  await Promise.all(ids.map((id) => deleteCover('movies', id)));
}

// --- TV Shows ---

export async function getTVShows(): Promise<TVShow[]> {
  return getAll<TVShow>(KEYS.tvShows);
}

export async function addTVShow(input: Omit<TVShow, 'id' | 'createdAt'>, id?: string): Promise<TVShow> {
  const tvShows = await getTVShows();
  const tvShow: TVShow = { ...input, id: id ?? newId(), createdAt: new Date().toISOString() };
  await saveAll(KEYS.tvShows, [...tvShows, tvShow]);
  return tvShow;
}

export async function updateTVShow(id: string, updates: Partial<TVShow>): Promise<void> {
  const tvShows = await getTVShows();
  const next = tvShows.map((t) => (t.id === id ? { ...t, ...updates } : t));
  await saveAll(KEYS.tvShows, next);
}

export async function deleteTVShow(id: string): Promise<void> {
  const tvShows = await getTVShows();
  await saveAll(
    KEYS.tvShows,
    tvShows.filter((t) => t.id !== id),
  );
  await deleteCover('tvshows', id);
}

export async function deleteTVShows(ids: string[]): Promise<void> {
  const tvShows = await getTVShows();
  const idSet = new Set(ids);
  await saveAll(
    KEYS.tvShows,
    tvShows.filter((t) => !idSet.has(t.id)),
  );
  await Promise.all(ids.map((id) => deleteCover('tvshows', id)));
}

// --- Anime ---

export async function getAnime(): Promise<Anime[]> {
  return getAll<Anime>(KEYS.anime);
}

export async function addAnime(input: Omit<Anime, 'id' | 'createdAt'>, id?: string): Promise<Anime> {
  const anime = await getAnime();
  const entry: Anime = { ...input, id: id ?? newId(), createdAt: new Date().toISOString() };
  await saveAll(KEYS.anime, [...anime, entry]);
  return entry;
}

export async function updateAnime(id: string, updates: Partial<Anime>): Promise<void> {
  const anime = await getAnime();
  const next = anime.map((a) => (a.id === id ? { ...a, ...updates } : a));
  await saveAll(KEYS.anime, next);
}

export async function deleteAnime(id: string): Promise<void> {
  const anime = await getAnime();
  await saveAll(
    KEYS.anime,
    anime.filter((a) => a.id !== id),
  );
  await deleteCover('anime', id);
}

export async function deleteAnimeEntries(ids: string[]): Promise<void> {
  const anime = await getAnime();
  const idSet = new Set(ids);
  await saveAll(
    KEYS.anime,
    anime.filter((a) => !idSet.has(a.id)),
  );
  await Promise.all(ids.map((id) => deleteCover('anime', id)));
}

// --- Vinyl/CD ---

export async function getVinylCDs(): Promise<VinylCD[]> {
  return getAll<VinylCD>(KEYS.vinyl);
}

export async function addVinylCD(input: Omit<VinylCD, 'id' | 'createdAt'>, id?: string): Promise<VinylCD> {
  const records = await getVinylCDs();
  const entry: VinylCD = { ...input, id: id ?? newId(), createdAt: new Date().toISOString() };
  await saveAll(KEYS.vinyl, [...records, entry]);
  return entry;
}

export async function updateVinylCD(id: string, updates: Partial<VinylCD>): Promise<void> {
  const records = await getVinylCDs();
  const next = records.map((r) => (r.id === id ? { ...r, ...updates } : r));
  await saveAll(KEYS.vinyl, next);
}

export async function deleteVinylCD(id: string): Promise<void> {
  const records = await getVinylCDs();
  await saveAll(
    KEYS.vinyl,
    records.filter((r) => r.id !== id),
  );
  await deleteCover('vinyl', id);
}

export async function deleteVinylCDs(ids: string[]): Promise<void> {
  const records = await getVinylCDs();
  const idSet = new Set(ids);
  await saveAll(
    KEYS.vinyl,
    records.filter((r) => !idSet.has(r.id)),
  );
  await Promise.all(ids.map((id) => deleteCover('vinyl', id)));
}

// --- Tabletop Games ---

export async function getTabletopGames(): Promise<TabletopGame[]> {
  return getAll<TabletopGame>(KEYS.tabletop);
}

export async function addTabletopGame(input: Omit<TabletopGame, 'id' | 'createdAt'>, id?: string): Promise<TabletopGame> {
  const games = await getTabletopGames();
  const entry: TabletopGame = { ...input, id: id ?? newId(), createdAt: new Date().toISOString() };
  await saveAll(KEYS.tabletop, [...games, entry]);
  return entry;
}

export async function updateTabletopGame(id: string, updates: Partial<TabletopGame>): Promise<void> {
  const games = await getTabletopGames();
  const next = games.map((g) => (g.id === id ? { ...g, ...updates } : g));
  await saveAll(KEYS.tabletop, next);
}

export async function deleteTabletopGame(id: string): Promise<void> {
  const games = await getTabletopGames();
  await saveAll(
    KEYS.tabletop,
    games.filter((g) => g.id !== id),
  );
  await deleteCover('tabletop', id);
}

export async function deleteTabletopGames(ids: string[]): Promise<void> {
  const games = await getTabletopGames();
  const idSet = new Set(ids);
  await saveAll(
    KEYS.tabletop,
    games.filter((g) => !idSet.has(g.id)),
  );
  await Promise.all(ids.map((id) => deleteCover('tabletop', id)));
}

// --- Daily recommendation ("try this today" on Home) ---
//
// One category's own random pick should stay fixed for the whole calendar
// day rather than re-rolling every time Home loads/refreshes - this is
// what makes that possible, keyed generically by category so future
// categories (Movies, Comics, etc.) can reuse it rather than each needing
// their own version.

/** Local calendar date as YYYY-MM-DD - deliberately not toISOString(),
 * which is UTC and can silently roll the date forward once local evening
 * time crosses midnight UTC. */
export function toLocalDateString(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

interface DailyPick {
  date: string;
  itemId: string;
}

async function getDailyPicks(): Promise<Record<string, DailyPick>> {
  const raw = await AsyncStorage.getItem(KEYS.dailyPicks);
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

// Real bug, confirmed directly: tapping Home's refresh button repeatedly
// (e.g. after not opening the app for a few days) could cycle through
// several different daily picks in one sitting, instead of staying fixed
// for the whole day the way it was designed to. Root cause was a race
// condition, not a logic error in the "stays fixed for today" check
// itself - HomeScreen.tsx used to read the stored pick, decide whether
// to reassign, and separately write a new one as three disconnected
// steps, each awaited independently. If refresh fired again (or a second
// category's own check ran) before an in-flight write had settled, two
// overlapping checks could both see "no valid pick yet" and each pick
// its own random item, with whichever write landed last silently
// winning - worse, since every category's pick lives together in one
// shared AsyncStorage blob (KEYS.dailyPicks), an overlapping write for
// a DIFFERENT category could also silently clobber this category's
// pick entirely, not just cause visible flicker.
//
// Fixed the same way lib/notifications.ts's cancel+schedule race was
// fixed: a serialize() lock, so the entire read-decide-write sequence
// for a category runs as one atomic unit, and any overlapping call
// waits for what's already in flight rather than racing it. Moved
// pickRandomUnread() here from HomeScreen.tsx (a pure function with no
// UI dependency) so the whole sequence can live inside this one locked
// function - getDailyPick/saveDailyPick as two separate exported steps
// were exactly what let HomeScreen.tsx's own code split them apart and
// reintroduce the race; getOrAssignDailyPick() below is the only way to
// touch a daily pick now, and it's structurally atomic, not just
// convention.
let dailyPickLock: Promise<void> = Promise.resolve();

function serializeDailyPick<T>(fn: () => Promise<T>): Promise<T> {
  const run = dailyPickLock.then(fn);
  dailyPickLock = run.then(
    () => {},
    () => {},
  );
  return run;
}

function pickRandomUnread<T extends { id: string }>(items: T[], isDone: (item: T) => boolean): T | null {
  const unread = items.filter((i) => !isDone(i));
  if (unread.length === 0) return null;
  return unread[Math.floor(Math.random() * unread.length)];
}

/** The one entry point for a category's "try this today" suggestion -
 * stays fixed for the whole calendar day (even across manual refreshes
 * or app reopens) unless the day changes or the previous pick got
 * marked done/deleted since it was chosen, in which case a new one is
 * assigned. The entire check-and-possibly-assign sequence is atomic via
 * serializeDailyPick() above - see that comment for why this replaced
 * the previous getDailyPick/saveDailyPick split. */
export async function getOrAssignDailyPick<T extends { id: string }>(
  category: string,
  items: T[],
  isDone: (item: T) => boolean,
  today: string,
): Promise<T | null> {
  return serializeDailyPick(async () => {
    const picks = await getDailyPicks();
    const stored = picks[category];
    if (stored && stored.date === today) {
      const stillValid = items.find((i) => i.id === stored.itemId && !isDone(i));
      if (stillValid) return stillValid;
    }
    const pick = pickRandomUnread(items, isDone);
    if (pick) {
      picks[category] = { date: today, itemId: pick.id };
      await AsyncStorage.setItem(KEYS.dailyPicks, JSON.stringify(picks));
    }
    return pick;
  });
}

// --- Data (Settings > Data) ---

export interface BackupPayload {
  app: 'media-base';
  version: 2;
  exportedAt: string;
  data: Record<string, string>;
  // Cover photos, base64-encoded, keyed by "category/id" - the whole
  // reason this moved from pasteable text to a real file. Version 1
  // backups predate this entirely and simply won't have one -
  // importAllData() below handles that as "nothing to restore", not an
  // error, so an old backup still restores everything it actually has.
  covers: Record<string, string>;
}

const COVER_CATEGORY_KEYS: { category: string; key: string }[] = [
  { category: 'books', key: KEYS.books },
  { category: 'comics', key: KEYS.comics },
  { category: 'movies', key: KEYS.movies },
  { category: 'tvshows', key: KEYS.tvShows },
  { category: 'anime', key: KEYS.anime },
  { category: 'vinyl', key: KEYS.vinyl },
  { category: 'tabletop', key: KEYS.tabletop },
];

/** Builds a full backup - every stored key's data, plus every item's
 * actual cover photo read and embedded as base64 - and writes it to one
 * JSON file in temporary storage, ready to hand to the OS share sheet
 * (Settings > Data > Save Backup File). Returns the file's local URI. */
export async function exportAllData(): Promise<string> {
  const allKeys = Object.values(KEYS);
  const pairs = await AsyncStorage.multiGet(allKeys);
  const data: Record<string, string> = {};
  for (const [key, value] of pairs) {
    if (value !== null) data[key] = value;
  }

  const covers: Record<string, string> = {};
  for (const { category, key } of COVER_CATEGORY_KEYS) {
    const raw = data[key];
    if (!raw) continue;
    let items: { id: string; coverImage?: string | null }[] = [];
    try {
      items = JSON.parse(raw);
    } catch {
      continue;
    }
    for (const item of items) {
      if (!item.coverImage) continue;
      const base64 = await FileSystem.readAsStringAsync(item.coverImage, {
        encoding: FileSystem.EncodingType.Base64,
      }).catch((err) => {
        console.warn('Media Base: failed to read cover for backup', item.id, err);
        return null;
      });
      if (base64) covers[`${category}/${item.id}`] = base64;
    }
  }

  const payload: BackupPayload = {
    app: 'media-base',
    version: 2,
    exportedAt: new Date().toISOString(),
    data,
    covers,
  };

  const fileName = `media-base-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const fileUri = `${FileSystem.cacheDirectory}${fileName}`;
  await FileSystem.writeAsStringAsync(fileUri, JSON.stringify(payload));
  return fileUri;
}

/** Restores data from a backup file (produced by exportAllData(), or an
 * older pasted-text export - version is checked, not assumed) at
 * fileUri. Throws if the file isn't a recognizable Media Base backup. */
export async function importAllData(fileUri: string): Promise<void> {
  const raw = await FileSystem.readAsStringAsync(fileUri).catch(() => null);
  if (raw === null) {
    throw new Error("Couldn't read that file.");
  }
  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("That doesn't look like a valid backup file.");
  }
  if (!parsed || parsed.app !== 'media-base' || typeof parsed.data !== 'object') {
    throw new Error("That doesn't look like a Media Base backup.");
  }

  // Real, confirmed bug: cover photo URIs are absolute paths rooted at
  // FileSystem.documentDirectory, which is a device/install-specific
  // root - completely different between, say, Expo Go's own sandbox and
  // a real compiled app's own separate container, even though
  // getCoverUri()'s category/id-based subpath is itself deterministic.
  // Restoring a backup on the SAME install it was exported from happened
  // to work by pure coincidence (same root both times) - restoring it on
  // a genuinely different install (confirmed directly: a backup made in
  // one environment, restored on a real UAT build) left every entry's
  // own coverImage field pointing at the OLD install's now-nonexistent
  // path, even though the actual cover files were being correctly
  // written to the NEW install's own valid path the whole time. Fixed by
  // restoring cover files first, tracking exactly which category/id
  // pairs actually succeeded, then rewriting each entry's own
  // coverImage field to the fresh, current-device path (or null, if no
  // cover exists for it) before the data itself gets written - never
  // carrying the old device's stale path through unmodified.
  const covers: Record<string, string> = parsed.covers ?? {};
  const restoredCoverKeys = new Set<string>();
  for (const [coverKey, base64] of Object.entries(covers)) {
    const [category, id] = coverKey.split('/');
    if (!category || !id) continue;
    await ensureCoverDirExists(category);
    const ok = await FileSystem.writeAsStringAsync(getCoverUri(category, id), base64 as string, {
      encoding: FileSystem.EncodingType.Base64,
    })
      .then(() => true)
      .catch((err) => {
        console.warn('Media Base: failed to restore cover', coverKey, err);
        return false;
      });
    if (ok) restoredCoverKeys.add(coverKey);
  }

  const validKeys = new Set(Object.values(KEYS));
  const entries: [string, string][] = [];
  for (const [key, rawValue] of Object.entries(parsed.data)) {
    if (!validKeys.has(key)) continue;
    const categoryEntry = COVER_CATEGORY_KEYS.find((c) => c.key === key);
    if (!categoryEntry) {
      // Not a category with cover photos at all (e.g. app settings) -
      // restore as-is, nothing to rewrite.
      entries.push([key, rawValue as string]);
      continue;
    }
    let items: { id: string; coverImage?: string | null; [k: string]: any }[];
    try {
      items = JSON.parse(rawValue as string);
    } catch {
      entries.push([key, rawValue as string]);
      continue;
    }
    const rewritten = items.map((item) => {
      if (!item.coverImage) return item;
      const coverKey = `${categoryEntry.category}/${item.id}`;
      return {
        ...item,
        coverImage: restoredCoverKeys.has(coverKey) ? getCoverUri(categoryEntry.category, item.id) : null,
      };
    });
    entries.push([key, JSON.stringify(rewritten)]);
  }
  await AsyncStorage.multiSet(entries);
}

/** One-time repair, not a recovery - clears any entry's coverImage
 * field if the file it points to genuinely no longer exists on disk.
 * Confirmed real need for this directly: entries added/restored before
 * importAllData()'s cross-device fix can carry a coverImage pointing at
 * a file that's actually gone (lost during an earlier, pre-fix restore
 * cycle), and no export/import round-trip can bring back a photo file
 * that isn't there anymore - exportAllData() would just keep silently
 * failing to read it and leaving it out, same as before. This clears
 * the stale reference itself, so the entry shows its category's normal
 * missing-cover placeholder instead of a permanently broken reference,
 * and so a fresh export afterward doesn't keep tripping over the same
 * dead paths. Returns how many entries were actually cleared, per
 * category, so the person triggering this gets a real, specific
 * result rather than a generic "done." */
export async function repairBrokenCoverReferences(): Promise<Record<string, number>> {
  const cleared: Record<string, number> = {};
  for (const { category, key } of COVER_CATEGORY_KEYS) {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) continue;
    let items: { id: string; coverImage?: string | null; [k: string]: any }[];
    try {
      items = JSON.parse(raw);
    } catch {
      continue;
    }
    let count = 0;
    const repaired = await Promise.all(
      items.map(async (item) => {
        if (!item.coverImage) return item;
        const info = await FileSystem.getInfoAsync(item.coverImage).catch(() => ({ exists: false }));
        if (info.exists) return item;
        count += 1;
        return { ...item, coverImage: null };
      }),
    );
    if (count > 0) {
      await AsyncStorage.setItem(key, JSON.stringify(repaired));
      cleared[category] = count;
    }
  }
  return cleared;
}

/** Every entry that currently has no cover photo, grouped by category -
 * the worklist for lib/coverFill.ts ("Fill Missing Cover Photos"). Run
 * repairBrokenCoverReferences() first if entries whose photo FILE is gone
 * (not just null) should be included too. */
export async function getEntriesMissingCovers(): Promise<{ category: string; items: any[] }[]> {
  const groups: { category: string; items: any[] }[] = [];
  for (const { category, key } of COVER_CATEGORY_KEYS) {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) continue;
    try {
      const items = JSON.parse(raw);
      if (!Array.isArray(items)) continue;
      const missing = items.filter((item) => item && item.id && !item.coverImage);
      if (missing.length > 0) groups.push({ category, items: missing });
    } catch {
      continue;
    }
  }
  return groups;
}

/** Writes freshly downloaded covers (id -> local file URI) into their
 * entries. Re-reads storage at write time and only fills an entry that
 * STILL has no cover, so nothing the person added by hand while a fill
 * was running can be overwritten. */
export async function applyFilledCovers(category: string, covers: Record<string, string>): Promise<void> {
  const entry = COVER_CATEGORY_KEYS.find((c) => c.category === category);
  if (!entry) return;
  const raw = await AsyncStorage.getItem(entry.key);
  if (!raw) return;
  let items: any[];
  try {
    items = JSON.parse(raw);
  } catch {
    return;
  }
  const updated = items.map((item) => (item && covers[item.id] && !item.coverImage ? { ...item, coverImage: covers[item.id] } : item));
  await AsyncStorage.setItem(entry.key, JSON.stringify(updated));
}

/** All-or-nothing wipe, per the confirmed Settings > Data > Delete Data design. */
export async function deleteAllData(): Promise<void> {
  await AsyncStorage.multiRemove(Object.values(KEYS));
  await deleteAllCovers();
}
