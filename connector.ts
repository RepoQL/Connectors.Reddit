// Follow one thread from a pair of archive scans to its evidence in sql/context.sql.
// fetch maintains source rows. analyze packs references to them once the scan settles.
// render publishes the full text for lookup and a much smaller structure for embedding.
import { Connector, InvalidImport, RateLimited, rqlObject, utf8Size, type Changes, type FetchResult,
  type ImportTarget, type ImportUri, type RqlObjectLiteralNode, type AnalyzeResult } from 'repoql:connector';

const DAY = 86400;
const LIMIT = 100;
const fields = {
  posts: 'id,subreddit,created_utc,author,score,title,selftext,num_comments',
  comments: 'id,subreddit,created_utc,author,score,link_id,parent_id,body',
};
type Kind = keyof typeof fields;
type Source = Record<string, unknown>;
interface Entry {
  id: string;
  posted: number;
  author: string | null;
  score: number | null;
  body: string;
  unavailable: boolean;
}
interface Post extends Entry { title: string; reported: number | null }
interface Reply extends Entry { thread: string; parent: string }
interface Window { start: number; end: number }
interface Scan extends Window {
  after: number;
  before: number;
  phase: Kind | 'expire';
  failures: number;
}

function startScan(now: string, days: number, last?: Window): Scan {
  if (!Number.isInteger(days) || days < 1 || days > 365) throw Error('DAYS must be an integer from 1 through 365.');
  const end = Math.floor(Date.parse(now) / 1000);
  if (last && last.end > end) throw Error('Import clock moved backwards.');
  const start = end - days * DAY;
  // Revisit delayed arrivals. Widening the window also reopens the older interval.
  const from = last && last.start <= start ? Math.max(start, last.end - 2 * DAY) : start;
  return { start, end, after: from - 1, before: end, phase: 'posts', failures: 0 };
}

function urlFor(sub: string, phase: Kind, s: Scan): string {
  return 'https://arctic-shift.photon-reddit.com/api/' + phase + '/search?subreddit=' + sub +
    '&fields=' + fields[phase] + '&limit=' + LIMIT + '&sort=desc&after=' + s.after + '&before=' + s.before;
}

function required(raw: unknown, field: string): string {
  if (typeof raw !== 'string') throw Error('Invalid archive field ' + field);
  return raw;
}

function numberOrNull(raw: unknown): number | null {
  return Number.isSafeInteger(raw) ? raw as number : null;
}

function unavailable(text: string): boolean {
  return /^\[\s*(deleted|removed|removed by reddit)\s*\]$/i.test(text.trim());
}

function entry(row: Source, kind: Kind, sub: string): Entry {
  const id = required(row.id, 'id');
  if (!/^[a-z0-9]{1,20}$/.test(id) || required(row.subreddit, 'subreddit').toLowerCase() !== sub)
    throw Error('Archive returned an invalid ID or a different subreddit.');
  const posted = numberOrNull(row.created_utc);
  if (posted === null || posted <= 0) throw Error('Missing creation time.');
  const text = kind === 'posts' ? required(row.selftext, 'selftext') : required(row.body, 'body');
  const hidden = unavailable(text);
  const author = typeof row.author === 'string' ? row.author.trim() : '';
  return { id, posted, author: !author || hidden || unavailable(author) ? null : author,
    score: numberOrNull(row.score), body: hidden ? '' : text, unavailable: hidden };
}

function readPage(data: unknown, kind: Kind, sub: string, s: Scan): (Post | Reply)[] {
  if (!Array.isArray(data) || data.length > LIMIT) throw Error('Expected an archive page.');
  const ids = new Set<string>();
  let previous = s.before;
  return data.map((row: Source) => {
    const item = entry(row, kind, sub);
    if (ids.has(item.id)) throw Error('Duplicate archive ID in one page.');
    ids.add(item.id);
    if (item.posted > previous || item.posted < s.after)
      throw Error('Page is out of order or outside the requested interval.');
    previous = item.posted;
    if (kind === 'posts') {
      const title = required(row.title, 'title');
      const hidden = item.unavailable || unavailable(title);
      return { ...item, title: hidden ? '' : title, body: hidden ? '' : item.body,
        author: hidden ? null : item.author, unavailable: hidden, reported: numberOrNull(row.num_comments) };
    }
    const link = required(row.link_id, 'link_id');
    const parent = required(row.parent_id, 'parent_id');
    if (!/^t3_[a-z0-9]{1,20}$/.test(link) || (parent !== link && !/^t1_[a-z0-9]{1,20}$/.test(parent)))
      throw Error('Invalid Reddit reply link.');
    return { ...item, thread: link.slice(3), parent };
  });
}

function advance(s: Scan, page: Entry[]): void {
  s.failures = 0;
  if (page.length < LIMIT) {
    s.phase = s.phase === 'posts' ? 'comments' : 'expire';
    s.before = s.end;
    return;
  }
  // Re-read the final second to avoid skipping ties. If the upper bound itself
  // was returned, the provider is using an inclusive boundary.
  const next = page[page.length - 1].posted + (page[0].posted === s.before ? 0 : 1);
  if (next >= s.before) throw Error('A full page shares a second. Cannot safely advance the archive cursor.');
  s.before = next;
}

// The entire embedding input is extractive. A change in votes cannot reorder the passages.
// Bound UTF-8 bytes as well as passage length, including for languages without spaces.
const BUDGET = 960;
const MIN_PASSAGE = 48;
function clip(text: string, bytes: number): string {
  let out = '';
  for (const ch of text) {
    const point = ch.codePointAt(0)!;
    bytes -= point < 128 ? 1 : point < 2048 ? 2 : point < 65536 ? 3 : 4;
    if (bytes < 0) break;
    out += ch;
  }
  return out.trim();
}

function prose(text: string): string {
  return text.replace(/^\s*>.*$/gm, '').replace(/https?:\/\/[^\s)]+/gi, '').replace(/\s+/g, ' ').trim();
}

function terms(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []);
}

function sameAuthor(post: Post, row: Reply): boolean {
  return !!post.author && post.author.toLowerCase() === row.author?.toLowerCase();
}

// A correction can be at the end of a long reply. Compete for space in short
// passages, cutting at a sentence or word boundary when one is close enough.
function passages(body: string): string[] {
  let text = prose(body);
  const result: string[] = [];
  while (text) {
    let part = clip(text, 235);
    if (part.length < text.length) {
      const sentence = Math.max(part.lastIndexOf('. '), part.lastIndexOf('? '), part.lastIndexOf('! '));
      const space = part.lastIndexOf(' ');
      if (sentence >= part.length / 2) part = part.slice(0, sentence + 1);
      else if (text[part.length] !== ' ' && space >= part.length / 2) part = part.slice(0, space);
    }
    result.push(part);
    text = text.slice(part.length).trimStart();
  }
  return result;
}

function structure(post: Post, replies: Reply[], first: boolean): string {
  const lead = clip(prose(post.title), 240);
  const body = first ? prose(post.body) : '';
  const opening = clip(body, replies.length ? 250 : 600);
  const chosen = [lead, opening && opening !== lead ? opening : ''].filter(Boolean);
  const seen = terms(chosen.join(' '));
  const parents = new Map(replies.map(r => ['t1_' + r.id, r.parent]));

  function branch(row: Reply): string {
    let key = 't1_' + row.id;
    for (let n = 0; n < 32; n++) {
      const parent = parents.get(key);
      if (!parent || parent.startsWith('t3_')) break;
      key = parent;
    }
    return key;
  }

  const frequency = new Map<string, number>();
  const candidates = replies.flatMap(row => {
    const meta = { op: sameAuthor(post, row), branch: branch(row), id: row.id, posted: row.posted };
    return passages(row.body).map(text => {
      const words = terms(text);
      for (const w of words) frequency.set(w, 1 + (frequency.get(w) ?? 0));
      return { text, words, ...meta };
    });
  });
  const selectedIds = new Set<string>();
  const selectedBranches = new Set<string>();
  let remaining = BUDGET - (utf8Size(chosen.join('\n')) - 2);
  for (let i = 0; i < 4 && remaining >= MIN_PASSAGE; i++) {
    let best: typeof candidates[number] | undefined;
    let highest = 0;
    for (const c of candidates) {
      if (selectedIds.has(c.id)) continue;
      let novel = 0, weight = 0;
      for (const w of c.words) {
        if (seen.has(w)) continue;
        novel++;
        weight += 1 / Math.sqrt(frequency.get(w)!);
      }
      if (!novel || novel < c.words.size * 0.28) continue;
      const score = Math.min(4, weight / Math.sqrt(c.words.size)) *
        (c.op ? 1.65 : 1) * (selectedBranches.has(c.branch) ? 0.65 : 1);
      // Prefer the closing passage when two from the same reply tie.
      if (score > highest || (score === highest && best &&
        (c.posted > best.posted || (c.posted === best.posted && c.id <= best.id)))) {
        highest = score;
        best = c;
      }
    }
    if (!best) break;
    const excerpt = clip(best.text, remaining - 1);
    chosen.push(excerpt);
    remaining -= 1 + utf8Size(excerpt) - 2;
    selectedIds.add(best.id);
    selectedBranches.add(best.branch);
    for (const word of best.words) seen.add(word);
  }
  // Spend spare capacity on the opening only after selecting the replies.
  // Keep the original excerpts intact, including their order and byte limits.
  if (body.length > opening.length && remaining >= MIN_PASSAGE) {
    const index = lead ? 1 : 0;
    const hasOpening = opening !== lead;
    // Replacing a line recovers its reservation. Inserting one costs a newline.
    const room = hasOpening ? remaining + utf8Size(opening) - 2 : remaining - 1;
    const expanded = clip(body, Math.min(600, room));
    if (expanded.length > opening.length) chosen.splice(index, hasOpening ? 1 : 0, expanded);
  }
  return clip(chosen.join('\n'), BUDGET) || 'Unavailable discussion';
}

function instant(time: number): string {
  return new Date(time * 1000).toISOString();
}

function properties(row: Entry) {
  return { author: row.author, posted: instant(row.posted), score: row.score, body: row.body, unavailable: row.unavailable };
}

function comment(row: Reply, post: Post, link: string): RqlObjectLiteralNode {
  return {
    key: row.id, kind: 'comment', headline: clip(row.body.replace(/\s+/g, ' '), 110) || 'Unavailable reply',
    content: row.body || 'No archived text',
    properties: { ...properties(row), parent: row.parent, is_op: sameAuthor(post, row), url: link + '_/' + row.id + '/' },
  };
}

// A part owns just a list of keys. Body edits can change boundaries without changing
// the thread ID, comment ID or Reddit permalink. The first part also holds the post.
interface Part { revision: number; keys: string[] }
const MAX_ROWS = 256;
const PART_BYTES = 320 * 1024;

export default class Reddit extends Connector {
  static parse(uri: ImportUri): ImportTarget {
    if (!/^[A-Za-z0-9_]{1,32}$/.test(uri.authority) || uri.path.length || uri.query.length)
      throw new InvalidImport('Name one subreddit, for example reddit://gardening.');
    const subreddit = uri.authority.toLowerCase();
    return { root: 'reddit://' + subreddit + '/', title: 'r/' + subreddit, target: { subreddit } };
  }

  private get subreddit(): string {
    return (this.import!.target as { subreddit: string }).subreddit;
  }

  private save(page: (Post | Reply)[]): void {
    if (!page.length) return;
    const ids = page.map(r => 'thread' in r ? r.thread : r.id);
    const posts = this.db.getMany<Post>('topics', [...new Set(ids)]);
    const keys = page.map(r => 'thread' in r ? r.thread + '/' + r.id : r.id);
    const comments = 'thread' in page[0] ? this.db.getMany<Reply>('responses', keys) : {};
    const changed = new Set<string>();
    for (let i = 0; i < page.length; i++) {
      const row = page[i], thread = ids[i], key = keys[i];
      if ('thread' in row && !posts[thread]) continue;
      const prior = 'thread' in row ? comments[key] : posts[key];
      // A stale replay must never put an explicitly removed body back in the index.
      if (prior?.unavailable || (prior && JSON.stringify(prior) === JSON.stringify(row))) continue;
      this.db.put('thread' in row ? 'responses' : 'topics', key, row, { time: instant(row.posted) });
      changed.add(thread);
    }
    if (!changed.size) return;
    const revisions = this.db.getMany<number>('revisions', [...changed]);
    for (const id of changed) this.db.put('revisions', id, (revisions[id] ?? 0) + 1);
  }

  private expire(start: number): boolean {
    const old = this.db.query("SELECT key FROM kv WHERE collection = 'topics' AND (value->>'posted')::BIGINT < $1 ORDER BY key LIMIT 100", [start]);
    let left = 1000;
    for (const { key } of old) {
      const id = key as string;
      const page = this.db.list('responses', { prefix: id + '/', limit: Math.min(left, 100) });
      for (const r of page.rows) this.db.remove('responses', r.key);
      if (page.next) return false;
      this.db.remove('topics', id);
      this.db.remove('revisions', id);
      left -= page.rows.length;
      if (!left) return false;
    }
    return old.length < 100;
  }

  fetch(cursor?: string): FetchResult {
    const scan: Scan = cursor ? JSON.parse(cursor) : startScan(this.clock.now(),
      Number(this.settings.get('DAYS') ?? '30'), this.pass?.full ? undefined : this.db.get<Window>('scans', 'completed'));
    for (let n = 0; n < 8 && !this.signal.aborted; n++) {
      if (scan.phase === 'expire') {
        if (!this.expire(scan.start)) continue;
        this.db.put('scans', 'completed', { start: scan.start, end: scan.end });
        // Absence from a listing is not proof of deletion. Only explicit markers
        // and the retention boundary retire evidence.
        return {};
      }
      const url = urlFor(this.subreddit, scan.phase, scan);
      try {
        const response = this.http.request({ url, headers: { 'User-Agent': 'RepoQL-Reddit/1.0 (+https://github.com/RepoQL/Connectors.Reddit)' } });
        if (response.status === 422 || response.status >= 500) {
          if (++scan.failures <= 4) return { cursor: JSON.stringify(scan), wait: 15 * 2 ** (scan.failures - 1) };
        }
        if (response.status !== 200) throw Error('Archive request failed (' + response.status + ').');
        const page = readPage((response.body as { data?: unknown })?.data, scan.phase, this.subreddit, scan);
        // The local interval stays half-open even if the server includes a boundary.
        this.save(page.filter(row => row.posted > scan.after && row.posted < scan.end));
        advance(scan, page);
      } catch (error) {
        if (error instanceof RateLimited) return { cursor: JSON.stringify(scan), wait: error.retryAfterSeconds };
        throw error;
      }
    }
    return { cursor: JSON.stringify(scan) };
  }

  private pack(id: string, revision?: number): void {
    let part = 0, bytes = 0;
    let keys: string[] = [];
    const write = () => {
      this.db.put<Part>('editions', id + '/' + part++, { revision: revision!, keys });
      keys = [];
      bytes = 0;
    };
    if (revision !== undefined) {
      let after: string | undefined;
      do {
        const page = this.db.list<Reply>('responses', { prefix: id + '/', after, limit: 64 });
        for (const row of page.rows) {
          const size = utf8Size(row.value);
          if (keys.length === MAX_ROWS || bytes + size > PART_BYTES) write();
          keys.push(row.key);
          bytes += size;
        }
        after = page.next;
      } while (after);
      write();
    }
    const previous = this.db.get<number>('sizes', id) ?? 0;
    for (let i = part; i < previous; i++) this.db.remove('editions', id + '/' + i);
    if (part) this.db.put('sizes', id, part);
    else this.db.remove('sizes', id);
  }

  analyze({ since, until }: Changes, cursor?: string): AnalyzeResult {
    const page = this.db.changes<number>('revisions', { since, until, after: cursor, limit: 100 });
    for (const row of page.changed) this.pack(row.key, row.value);
    for (const id of page.removed) this.pack(id);
    return page.next ? { cursor: page.next } : {};
  }

  render({ since, until }: Changes): void {
    let after: string | undefined;
    do {
      const page = this.db.changes<Part>('editions', { since, until, after, limit: 50 });
      const ids = [...new Set(page.changed.map(r => r.key.split('/')[0]))];
      const topics = this.db.getMany<Post>('topics', ids);
      for (const { key, value } of page.changed) {
        const [id, index] = key.split('/');
        const post = topics[id];
        const first = index === '0';
        const items = this.db.getMany<Reply>('responses', value.keys);
        const replies = value.keys.map(k => items[k]);
        const url = 'https://www.reddit.com/r/' + this.subreddit + '/comments/' + id + '/';
        const time = Math.max(post.posted, ...replies.map(r => r.posted));
        this.files.write('threads/' + key + '.rqlobject', rqlObject({
          kind: first ? 'thread' : 'continuation',
          headline: clip(post.title.replace(/\s+/g, ' '), 450) || 'Unavailable post',
          structure: structure(post, replies, first),
          content: first ? post.body || post.title || 'No archived text' : 'More replies',
          properties: { thread: id, subreddit: this.subreddit, url,
            ...(first ? { ...properties(post), title: post.title, reported: post.reported } : {}) },
          nodes: replies.map(row => comment(row, post, url)),
        }), { time: instant(time), origin: url });
      }
      for (const key of page.removed) this.files.remove('threads/' + key + '.rqlobject');
      after = page.next;
    } while (after);
  }
}
