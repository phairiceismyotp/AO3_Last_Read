// ==UserScript==
// @name         AO3 Last Read
// @namespace    https://github.com/phairiceismyotp/AO3_Last_Read
// @version      1.0.0
// @description  Save and resume AO3 reading progress across works and chapters.
// @author       phairiceismyotp (or3zz - Nguyen Tin)
// @license      AGPL-3.0-only
// @match        https://archiveofourown.org/*
// @grant        GM_registerMenuCommand
// @noframes
// @run-at       document-end
// ==/UserScript==
(function () {
  'use strict';

  const origin = 'https://archiveofourown.org';
  const numeric = value => typeof value === 'string' && /^\d{1,20}$/.test(value);
  const text = node => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const pages = new WeakMap();
  const measurements = new WeakMap();

  function routeOf(value) {
    let url;
    try { url = new URL(value, origin); } catch { return null; }
    if (url.origin !== origin || url.protocol !== 'https:' || url.username || url.password) return null;
    const match = url.pathname.match(/^((?:\/collections\/[^/]+)?)\/works\/(\d{1,20})(?:\/chapters\/(\d{1,20}))?\/?$/);
    if (!match) return null;
    const [, collection, workId, chapterId] = match;
    const full = url.searchParams.get('view_full_work') === 'true';
    return {
      workId, collection, route: full ? 'full' : chapterId ? 'chapter' : 'root',
      chapterId: full ? null : chapterId ?? null,
      adult: url.searchParams.get('view_adult') === 'true', hash: url.hash,
      path: url.pathname, search: url.search,
    };
  }

  function workUrl(workId, key, { collection = '', adult = false } = {}) {
    if (!numeric(workId) || typeof key !== 'string' ||
        (collection !== '' && !/^\/collections\/[^/?#\\]+$/.test(collection)) ||
        !/^(single|full|chapter:\d{1,20})$/.test(key)) return null;
    const url = new URL(origin + collection + '/works/' + workId);
    if (key.startsWith('chapter:')) url.pathname += '/chapters/' + key.slice(8);
    if (key === 'full') url.searchParams.set('view_full_work', 'true');
    if (adult) url.searchParams.set('view_adult', 'true');
    const route = routeOf(url);
    return route?.collection === collection && route.workId === workId ? url.href : null;
  }

  function link(node) {
    const name = text(node);
    const href = node.getAttribute('href')?.trim();
    if (!name || !href) return null;
    try {
      const url = new URL(href, origin);
      if (url.origin === origin && url.protocol === 'https:') return { name, href: url.href };
    } catch { return null; }
    return null;
  }

  function title(node) {
    return text(node).replace(/^Work Text:\s*/i, '').trim();
  }

  function metadata$1(skin, meta) {
    const outside = selector => [...skin.querySelectorAll(selector)].filter(n => !n.closest('#chapters'));
    const workTitle = title(outside('.preface .title')[0]);
    const authors = outside(".byline a[rel='author'], .preface a[rel='author']").map(link).filter(Boolean);
    const tags = meta?.querySelector('dd.relationship.tags');
    const entries = tags?.querySelectorAll('a.tag');
    const first = entries && Array.from(entries, link).find(Boolean);
    const relationships = first ? [first] : tags && !entries.length && !text(tags) ? [] : null;
    return { workTitle, authors, relationships };
  }

  function story(container) {
    if (container.matches('.userstuff')) return container;
    for (const selector of [":scope > .userstuff[role='article']", ':scope > .userstuff.module',
      ".userstuff[role='article']", ':scope > .userstuff', '.userstuff']) {
      const matches = [...container.querySelectorAll(selector)].filter(n =>
        !n.closest('.preface, .summary, .notes, .comments'));
      if (matches.length) return matches.length === 1 ? matches[0] : null;
    }
    return null;
  }

  function chapter(container, route, select, index, count) {
    const body = story(container);
    if (!body) return null;
    const headings = [...container.querySelectorAll('.title')].filter(n =>
      !body.contains(n) && !n.closest('.summary, .notes, .comments'));
    const ids = new Set();
    if (route.chapterId) ids.add(route.chapterId);
    for (const heading of headings) {
      for (const anchor of heading.querySelectorAll("a[href*='/chapters/']")) {
        const target = routeOf(anchor.getAttribute('href'));
        if (target?.workId !== route.workId || !target.chapterId) return null;
        ids.add(target.chapterId);
      }
    }
    const selected = route.route !== 'full' && select?.selectedOptions?.[0];
    const option = numeric(selected?.value) ? selected : null;
    if (option) ids.add(option.value);
    if (ids.size > 1) return null;
    const chapterId = [...ids][0] ?? null;
    const clean = node => title(node).replace(/^chapter\s+\d+\s*[:.\-–—]?\s*/i, '')
      .replace(/^\d+\s*[:.\-–—]\s*/, '').trim();
    const chapterTitle = clean(option) || clean(headings[0]);
    const number = (text(option) || text(headings[0])).match(/^(?:chapter\s+(\d+)\b|(\d+)\s*[.:])/i);
    const chapterNumber = count > 1 ? index + 1 : Number(number?.[1] ?? number?.[2]) || null;
    return { body, chapterId, chapterNumber, chapterTitle };
  }

  function inspect(url, document) {
    const route = routeOf(url);
    if (!route) {
      try {
        const parsed = new URL(url, origin);
        if (parsed.origin === origin && /^(?:\/collections\/[^/]+)?\/works(?:\/|$)/.test(parsed.pathname))
          return { status: 'invalid-route' };
      } catch { return { status: 'invalid-route' }; }
      return { status: 'unsupported' };
    }
    const skin = document.querySelector('#workskin');
    const root = skin?.querySelector('#chapters');
    if (!root) return { ...route, status: 'missing-content' };
    const meta = document.querySelector('dl.work.meta.group');
    const select = document.querySelector("#selected_id, select[name='selected_id']");
    const containers = [...root.querySelectorAll(':scope > .chapter')];
    if (!containers.length) containers.push(root);
    const chapters = containers.map((node, i) => chapter(node, route, select, i, containers.length));
    const full = route.route === 'full';
    if (chapters.some(c => !c) || (!full && chapters.length > 1))
      return { ...route, status: 'ambiguous-content' };
    const ids = chapters.map(c => c.chapterId).filter(Boolean);
    if (new Set(ids).size !== ids.length) return { ...route, status: 'ambiguous-chapter' };
    const chapterId = full ? null : chapters[0].chapterId;
    // A lone visible chapter is insufficient evidence of a completed one-shot.
    const term = [...(meta?.querySelectorAll('dt') ?? [])].find(n => /^chapters:$/i.test(text(n)));
    const count = text(term?.nextElementSibling);
    const oneShot = chapters.length === 1 && /^1\s*\/\s*1$/.test(count);
    const single = !select && containers[0] === root && oneShot;
    if (!full && !chapterId && !single) return { ...route, status: 'missing-id' };
    const key = full ? 'full' : chapterId ? 'chapter:' + chapterId : 'single';
    const page = { ...route, status: 'ok', key, chapterId, metadata: metadata$1(skin, meta) };
    const counts = count.match(/^([1-9]\d*)\s*\/\s*(\d+|\?)$/);
    if (chapters.length > 1 || counts) {
      page.metadata.oneShot = oneShot;
      page.metadata.finalChapterId = null;
    }
    if (counts && counts[1] === counts[2] && !oneShot) {
      const published = Number(counts[1]);
      const options = Array.from(select?.options ?? []).filter(o => numeric(o.value));
      if (options.length === published) page.metadata.finalChapterId = options.at(-1).value;
      else if (full && chapters.length === published) page.metadata.finalChapterId = ids.length === published ? ids.at(-1) : null;
      else if (chapterId && chapters[0].chapterNumber === published)
        page.metadata.finalChapterId = chapterId;
    }
    pages.set(page, { chapters, view: document.defaultView });
    return page;
  }

  const excluded = '.notes, .summary, .comments, .preface, .landmark, [hidden], script, style';

  // Use ranges for runs of inline content, splitting only at line breaks and block boundaries.
  function storyBlocks(body) {
    const blocks = [];
    let range;
    function flush() {
      if (range) blocks.push(range);
      range = null;
    }
    function visit(node) {
      if (node.nodeType === 3) {
        if (!text(node)) return;
        if (!range) {
          range = body.ownerDocument.createRange();
          range.setStartBefore(node);
        }
        range.setEndAfter(node);
        return;
      }
      if (node.nodeType !== 1) return;
      if (node.matches(excluded) || (/^H[1-6]$/.test(node.tagName) && /^Work Text:$/i.test(text(node)))) {
        flush();
        return;
      }
      if (node.tagName === 'P') {
        flush();
        if (text(node)) blocks.push(node);
        return;
      }
      const boundary = node.matches('br, div, section, blockquote, li, pre, h1, h2, h3, h4, h5, h6');
      if (boundary) flush();
      for (const child of node.childNodes) visit(child);
      if (boundary) flush();
    }
    for (const child of body.childNodes) visit(child);
    flush();
    return blocks;
  }

  function bounds(node, y) {
    const rect = node.getBoundingClientRect();
    return { top: rect.top + y, bottom: rect.bottom + y };
  }

  // Cache text only for the active chapter. Geometry can change without a DOM mutation.
  function chapterBlocks(state, body) {
    const cache = state.cache;
    if (cache?.body === body && !cache.observer.takeRecords().length) return cache.blocks;
    cache?.observer.disconnect();
    const blocks = storyBlocks(body).map(node => ({
      node, value: node.nodeType ? text(node) : node.toString().trim(),
    })).filter(block => block.value);
    if (state.view.MutationObserver) {
      const observer = new state.view.MutationObserver(() => {
        observer.disconnect();
        state.cache = null;
      });
      observer.observe(body, { subtree: true, childList: true, characterData: true, attributes: true });
      state.cache = { body, blocks, observer };
    }
    return blocks;
  }

  function release(page) {
    const state = pages.get(page);
    state?.cache?.observer.disconnect();
    pages.delete(page);
  }

  function measureTop(page) {
    const state = pages.get(page);
    if (!state?.chapters[0].body.isConnected || !Number.isFinite(state.view?.scrollY))
      return { status: 'missing-layout' };
    const result = { status: 'ok', scrollY: state.view.scrollY };
    measurements.set(result, { body: state.chapters[0].body, targets: [], view: state.view });
    return result;
  }

  function measure(page, chapterId, sampleY) {
    const state = pages.get(page);
    if (!state) return { status: 'missing-content' };
    const { chapters, view } = state;
    if (!view || !Number.isFinite(view.scrollY) || !Number.isFinite(view.innerHeight) || view.innerHeight <= 0)
      return { status: 'missing-layout' };
    const { scrollY: currentY, innerHeight: viewportHeight } = view;
    const scrollY = sampleY ?? currentY;
    const regions = chapters.map(c => bounds(c.body, currentY));
    if (chapters.some(c => !c.body.isConnected) || regions.some((r, i) =>
      !Number.isFinite(r.top) || !Number.isFinite(r.bottom) || r.bottom <= r.top ||
      (i && r.top < regions[i - 1].bottom))) return { status: 'missing-layout' };
    let i;
    if (chapterId !== undefined) {
      i = chapters.findIndex(c => numeric(chapterId) && c.chapterId === chapterId);
      if (i < 0) return { status: 'missing-id' };
    } else {
      i = regions.findIndex(r => r.top <= scrollY + 4 && r.bottom > scrollY + 8);
      if (i < 0) i = regions.findIndex(r => r.top > scrollY);
      if (i < 0) i = chapters.length - 1;
    }
    const { body, ...info } = chapters[i];
    if (page.key === 'full' && !info.chapterId) return { status: 'missing-id' };
    const targets = [], blocks = [];
    for (const { node, value } of chapterBlocks(state, body)) {
      const rect = bounds(node, currentY);
      if (!Number.isFinite(rect.top) || !Number.isFinite(rect.bottom) || rect.bottom <= rect.top) continue;
      targets.push(node);
      blocks.push({ ...rect, text: value });
      // A scroll sample needs only the first matching block and its two neighbors.
      if (sampleY !== undefined && blocks.length >= 2) {
        const previous = blocks.at(-2);
        if (previous.top <= scrollY + 4 && previous.bottom > scrollY + 8) {
          blocks.splice(0, blocks.length - 3);
          targets.splice(0, targets.length - 3);
          break;
        }
      }
    }
    if (!blocks.length) return { status: 'missing-content' };
    const result = { status: 'ok', ...info, regions, blocks, scrollY, viewportHeight };
    const scroller = view.document?.scrollingElement;
    if (scroller) result.maxScrollY = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    measurements.set(result, { body, targets, view });
    return result;
  }

  // Only execute explicit Reader commands. A null index means the top of the page.
  function align(measurement, index) {
    const state = measurements.get(measurement);
    if (!state?.body.isConnected) return false;
    const { body, targets, view } = state;
    let top = 0;
    if (index !== null) {
      const target = targets[index];
      if (!Number.isInteger(index) || !target || !body.contains(target.commonAncestorContainer ?? target))
        return false;
      const rect = bounds(target, view.scrollY);
      if (rect.bottom <= rect.top) return false;
      top = rect.top;
    }
    view.scrollTo({ top, behavior: 'instant' });
    return true;
  }

  function observeContent(document, onChange, timeout, signal) {
    const view = document.defaultView;
    const observer = new view.MutationObserver(onChange);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    const timer = view.setTimeout(stop, timeout);
    view.addEventListener('load', onChange, { once: true });
    signal.addEventListener('abort', stop, { once: true });
    function stop() {
      observer.disconnect();
      view.clearTimeout(timer);
      view.removeEventListener('load', onChange);
      signal.removeEventListener('abort', stop);
    }
    return stop;
  }

  function observeLayout(page, onChange) {
    const state = pages.get(page);
    if (!state) return () => {};
    state.stop?.();
    const { view, chapters } = state;
    const observer = new view.ResizeObserver(() => onChange());
    for (const { body } of chapters) observer.observe(body);
    const loaded = () => onChange();
    view.addEventListener('load', loaded);
    state.stop = () => {
      observer.disconnect();
      view.removeEventListener('load', loaded);
    };
    return state.stop;
  }

  function replace(url) {
    if (!routeOf(url)) return false;
    globalThis.location.replace(new URL(url, origin).href);
    return true;
  }

  var Page = /*#__PURE__*/Object.freeze({
    __proto__: null,
    align: align,
    inspect: inspect,
    measure: measure,
    measureTop: measureTop,
    observeContent: observeContent,
    observeLayout: observeLayout,
    release: release,
    replace: replace,
    workUrl: workUrl
  });

  const MIN_MATCH_SCORE = 0.55;
  const MIN_MATCH_GAP = 0.08;
  const ANCHOR_TEXT_LIMIT = 500;
  const ANCHOR_WEIGHTS = Object.freeze({ text: 0.7, before: 0.15, after: 0.15 });

  // Coordinates are document pixels. Page supplies blocks from the selected chapter only.
  function progress({ regions, scrollY, viewportHeight }) {
    if (!Array.isArray(regions) || !regions.length || !Number.isFinite(scrollY) ||
        !Number.isFinite(viewportHeight) || viewportHeight <= 0) return null;
    let end = -Infinity;
    for (const region of regions) {
      if (!Number.isFinite(region?.top) || !Number.isFinite(region.bottom) ||
          region.top < end || region.bottom <= region.top) return null;
      end = region.bottom;
    }
    if (scrollY <= regions[0].top + 2) return 0;
    const lengthTo = y => regions.reduce((sum, { top, bottom }) =>
      sum + Math.max(0, Math.min(bottom, y) - top), 0);
    const total = lengthTo(end - viewportHeight);
    const ratio = total ? lengthTo(scrollY) / total : 1;
    return ratio < 0.005 ? 0 : Math.min(1, ratio);
  }

  function normalize$1(value) {
    const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
    const half = ANCHOR_TEXT_LIMIT / 2;
    return text.length > ANCHOR_TEXT_LIMIT ? text.slice(0, half) + ' … ' + text.slice(-half) : text;
  }

  function texts(blocks) {
    if (!Array.isArray(blocks) || !blocks.length) return null;
    const values = Array.from(blocks, block => normalize$1(block?.text));
    return values.every(Boolean) ? values : null;
  }

  function context(values, i) {
    return { before: values[i - 1] ?? '', text: values[i], after: values[i + 1] ?? '' };
  }

  function capture(measurement) {
    const { blocks, scrollY } = measurement ?? {};
    if (!Array.isArray(blocks) || !blocks.length) return null;
    for (const b of blocks) {
      if (!Number.isFinite(b?.top) || !Number.isFinite(b.bottom) || b.bottom <= b.top) return null;
    }
    const ratio = progress(measurement);
    if (ratio === null) return null;
    let i = blocks.findIndex(b => b.top <= scrollY + 4 && b.bottom > scrollY + 8);
    if (i < 0) i = blocks.findIndex(b => b.top > scrollY);
    if (i < 0) i = blocks.length - 1;
    const start = Math.max(0, i - 1);
    const values = texts(blocks.slice(start, i + 2));
    return values && { progress: ratio, anchor: context(values, i - start) };
  }

  function dice(a, b) {
    a = a.toLowerCase();
    b = b.toLowerCase();
    if (a === b) return 1;
    if (Math.min(a.length, b.length) < 3) return 0;
    const pairs = new Map();
    for (let i = 1; i < a.length; i++) {
      const pair = a.slice(i - 1, i + 1);
      pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
    }
    let matches = 0;
    for (let i = 1; i < b.length; i++) {
      const pair = b.slice(i - 1, i + 1);
      if (pairs.get(pair)) {
        matches++;
        pairs.set(pair, pairs.get(pair) - 1);
      }
    }
    return 2 * matches / (a.length + b.length - 2);
  }

  function resolve(measurement, position) {
    const missing = { status: 'missing' };
    const ambiguous = { status: 'ambiguous' };
    if (!Number.isFinite(position?.progress) || position.progress < 0 || position.progress > 1)
      return missing;
    if (position.progress === 0) return { status: 'top' };
    const values = texts(measurement?.blocks);
    const source = position.anchor;
    const keys = Object.keys(ANCHOR_WEIGHTS);
    if (!values || keys.some(key => typeof source?.[key] !== 'string')) return missing;
    const anchor = Object.fromEntries(keys.map(key => [key, normalize$1(source[key])]));
    if (!anchor.text) return missing;
    const candidates = values.map((_, i) => context(values, i));
    const found = index => ({ status: 'found', index });
    const exact = candidates.filter(c => keys.every(key => c[key] === anchor[key]));
    if (exact.length > 1) return ambiguous;
    if (exact.length) return found(candidates.indexOf(exact[0]));
    if (anchor.before && anchor.after) {
      const neighbors = candidates.filter(c => c.before === anchor.before && c.after === anchor.after);
      if (neighbors.length === 1) return found(candidates.indexOf(neighbors[0]));
    }
    const active = keys.filter(key => anchor[key]);
    const weight = active.reduce((sum, key) => sum + ANCHOR_WEIGHTS[key], 0);
    let best = 0, second = 0, index = -1;
    candidates.forEach((candidate, i) => {
      const score = active.reduce((sum, key) =>
        sum + ANCHOR_WEIGHTS[key] * dice(anchor[key], candidate[key]), 0) / weight;
      if (score > best) {
        second = best;
        best = score;
        index = i;
      } else second = Math.max(second, score);
    });
    if (best + Number.EPSILON < MIN_MATCH_SCORE) return missing;
    return best - second + Number.EPSILON < MIN_MATCH_GAP ? ambiguous : found(index);
  }

  const STORAGE_PREFIX = 'ao3lr:';
  const WORK_PREFIX = STORAGE_PREFIX + 'work:';
  const RESUME_KEY = STORAGE_PREFIX + 'resume';
  const CLEAR_REVISION = STORAGE_PREFIX + 'clear-revision';
  const PENDING_PREFIX = STORAGE_PREFIX + 'pending:';
  const WRITE_LOCK = STORAGE_PREFIX + 'write';
  const BACKUP_FORMAT = 'ao3-last-read';
  const BACKUP_VERSION = 1.0;
  const MAX_BACKUP_BYTES = 4_000_000;
  const MAX_BACKUP_WORKS = 10_000;

  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const id = value => typeof value === 'string' && /^\d{1,20}$/.test(value);
  const validKey = key => typeof key === 'string' && /^(single|full|chapter:\d{1,20})$/.test(key);
  const clean = (value, limit) => typeof value === 'string'
    ? value.replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim().slice(0, limit) : '';

  function timestamp(value) {
    if (typeof value !== 'string' ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{3})?Z$/.test(value)) return null;
    const ms = Date.parse(value);
    if (!Number.isFinite(ms)) return null;
    const iso = new Date(ms).toISOString();
    return iso === value.replace(/(\d\d:\d\d:\d\d)Z$/, '$1.000Z') ? iso : null;
  }

  function links(list, origin) {
    if (!Array.isArray(list)) return [];
    const result = [];
    for (const item of list.slice(0, 30)) {
      const name = clean(item?.name, 200);
      const href = item?.href;
      if (!name || typeof href !== 'string' || !href.trim() || href.length > 2048) continue;
      let url;
      try { url = new URL(href, origin); } catch { continue; }
      if (url.protocol === 'https:' && url.origin === origin && url.href.length <= 2048)
        result.push({ name, href: url.href });
    }
    return result;
  }

  function metadata(data, origin) {
    const rel = links(data?.relationships, origin);
    return {
      workTitle: clean(data?.workTitle, 500),
      oneShot: typeof data?.oneShot === 'boolean' ? data.oneShot : undefined,
      finalChapterId: id(data?.finalChapterId) || data?.finalChapterId === null ? data.finalChapterId : undefined,
      authors: links(data?.authors, origin),
      relationships: rel.length ? rel.slice(0, 1) :
        Array.isArray(data?.relationships) && !data.relationships.length ? [] : null,
    };
  }

  function position(key, data) {
    if (!validKey(key) || !object(data)) return null;
    const { progress, anchor, chapterId, chapterNumber } = data;
    const updatedAt = timestamp(data.updatedAt);
    if (!Number.isFinite(progress) || progress < 0 || progress > 1 ||
        !object(anchor) || ['text', 'before', 'after'].some(k => typeof anchor[k] !== 'string') ||
        !anchor.text.trim() || (!updatedAt && data.updatedAt != null && data.updatedAt !== '') ||
        (key === 'full' && chapterId != null && !id(chapterId))) return null;
    const { before, text, after } = anchor;
    return {
      ...(key === 'full' && chapterId != null ? { chapterId } : {}),
      chapterNumber: Number.isInteger(chapterNumber) && chapterNumber > 0 &&
        chapterNumber <= 1_000_000 ? chapterNumber : null,
      chapterTitle: clean(data.chapterTitle, 500),
      anchor: { before, text, after }, progress, updatedAt,
    };
  }

  function normalize(data, origin, counts) {
    if (!id(data?.workId) || !object(data.positions)) return null;
    const positions = {};
    for (const [key, value] of Object.entries(data.positions)) {
      const item = position(key, value);
      if (item) positions[key] = item;
      else if (counts) counts.invalidPositions++;
      else return null;
    }
    if (!Object.keys(positions).length) return null;
    const firstSavedAt = Object.values(positions).reduce((first, p) =>
      p.updatedAt && (!first || p.updatedAt < first) ? p.updatedAt : first, timestamp(data.firstSavedAt));
    return { workId: data.workId, firstSavedAt, ...metadata(data, origin), positions };
  }

  const time = item => item?.updatedAt ?? '';

  function summary({ positions, ...info }) {
    let key;
    for (const candidate of Object.keys(positions)) {
      if (!key || time(positions[candidate]) > time(positions[key]) ||
          (time(positions[candidate]) === time(positions[key]) && candidate < key)) key = candidate;
    }
    return { ...info, key, position: positions[key] };
  }

  function merge(current, incoming) {
    if (!current) return incoming;
    const newer = time(summary(incoming).position) > time(summary(current).position);
    const [first, other] = newer ? [incoming, current] : [current, incoming];
    const positions = { ...current.positions };
    for (const [key, item] of Object.entries(incoming.positions)) {
      if (!positions[key] || time(item) > time(positions[key])) positions[key] = item;
    }
    return {
      workId: first.workId,
      firstSavedAt: [current.firstSavedAt, incoming.firstSavedAt].filter(Boolean).sort()[0] ?? null,
      workTitle: first.workTitle || other.workTitle,
      oneShot: first.oneShot ?? other.oneShot,
      finalChapterId: first.finalChapterId === undefined ? other.finalChapterId : first.finalChapterId,
      authors: first.authors.length ? first.authors : other.authors,
      relationships: first.relationships ?? other.relationships,
      positions,
    };
  }

  function failure(error) {
    if (error.name === 'QuotaExceededError') return { status: 'quota' };
    if (error.name === 'AbortError') return { status: 'cancelled' };
    return { status: 'blocked', error };
  }

  function storageKeys(storage) {
    const result = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key === RESUME_KEY || key === CLEAR_REVISION || key?.startsWith(WORK_PREFIX) || key?.startsWith(PENDING_PREFIX)) result.push(key);
    }
    return result;
  }

  function validApproval(value) {
    return id(value?.workId) && validKey(value.positionKey) && timestamp(value.updatedAt) &&
      typeof value.path === 'string' && /^\/(?!\/)[^?#]*$/.test(value.path) &&
      typeof value.search === 'string' && /^(?:\?[^#]*)?$/.test(value.search) &&
      Number.isSafeInteger(value.expiresAt) && value.expiresAt > Date.now();
  }

  function createRepository(env = globalThis) {
    const cache = new Map();
    let origin, notify, locks, unavailable;

    function read(workId) {
      if (!id(workId)) return { status: 'invalid' };
      let raw;
      try { raw = env.localStorage.getItem(WORK_PREFIX + workId); }
      catch (error) { return failure(error); }
      if (raw === null) return { status: 'missing' };
      let data;
      try { data = JSON.parse(raw); } catch { return { status: 'corrupt' }; }
      const work = normalize(data, origin);
      return work?.workId === workId ? { status: 'ok', work, latest: summary(work) } : { status: 'corrupt' };
    }

    function update(workId, result) {
      const before = cache.get(workId);
      if (!['ok', 'missing'].includes(result.status)) {
        if (result.status === 'corrupt') cache.delete(workId);
        notify({ workId, before, ...result });
        return;
      }
      const after = result.latest;
      if (JSON.stringify(before) === JSON.stringify(after)) return;
      if (after) cache.set(workId, after);
      else cache.delete(workId);
      notify({ workId, before, after });
    }

    function summaries() {
      return [...cache.values()].sort((a, b) =>
        time(b.position).localeCompare(time(a.position)) || (a.workId < b.workId ? -1 : 1));
    }

    function scan() {
      const names = storageKeys(env.localStorage);
      return {
        ids: new Set(names.filter(k => k.startsWith(WORK_PREFIX)).map(k => k.slice(WORK_PREFIX.length)).filter(id)),
        pending: names.filter(k => k.startsWith(PENDING_PREFIX)),
      };
    }

    function load() {
      unavailable = true;
      cache.clear();
      let ids, pending;
      try { ({ ids, pending } = scan()); } catch (error) { return failure(error); }
      const errors = [];
      for (const workId of ids) {
        const result = read(workId);
        if (result.status === 'blocked') {
          cache.clear();
          return result;
        }
        if (result.status === 'corrupt') errors.push(workId);
        if (result.work) cache.set(workId, result.latest);
      }
      unavailable = false;
      return { status: errors.length ? 'partial' : 'ok', errors, summaries: summaries(),
        recover: pending.length ? signal => recover(pending, signal) : null };
    }

    function reload() {
      const result = load();
      notify({ reset: true, ...result });
    }

    function changed(event) {
      try {
        if (event.storageArea && event.storageArea !== env.localStorage) return;
      } catch (error) { return notify(failure(error)); }
      if (event.key === null) return reload();
      if (!event.key.startsWith(WORK_PREFIX)) return;
      const workId = event.key.slice(WORK_PREFIX.length);
      if (!id(workId)) return;
      if (unavailable) return reload();
      update(workId, read(workId));
    }

    function restored(event) {
      if (event.persisted) reload();
    }

    function open(site, onChange = () => {}) {
      origin = site;
      notify = change => {
        // A listener failure must not turn a committed write into a reported storage failure.
        try { onChange(change); } catch (error) { console.error(error); }
      };
      try { locks = env.navigator?.locks; } catch { locks = null; }
      env.addEventListener('storage', changed);
      env.addEventListener('pageshow', restored);
      return {
        ...load(), readOnly: !locks,
        stop() {
          env.removeEventListener('storage', changed);
          env.removeEventListener('pageshow', restored);
        },
      };
    }

    async function locked(action, signal, reading = false) {
      if (signal?.aborted) return { status: 'cancelled' };
      if (!locks && !reading) return { status: 'read-only' };
      const run = () => {
        if (signal?.aborted) return { status: 'cancelled' };
        try { return action(); } catch (error) { return failure(error); }
      };
      try { return locks ? await locks.request(WRITE_LOCK, { signal }, run) : run(); }
      catch (error) {
        return signal?.aborted ? { status: 'cancelled' } : { status: 'lock-error', error };
      }
    }

    function write(work) {
      env.localStorage.setItem(WORK_PREFIX + work.workId, JSON.stringify(work));
      update(work.workId, { status: 'ok', latest: summary(work) });
      return { status: 'saved' };
    }

    function clearRevision() {
      try { return env.localStorage.getItem(CLEAR_REVISION); }
      catch { return undefined; }
    }

    function save(workId, sample, info, signal) {
      return locked(() => commit(workId, sample, info), signal);
    }

    function commit(workId, sample, info) {
      if (sample) {
        const revision = clearRevision();
        if (revision === undefined || sample.revision === undefined) return { status: 'blocked' };
        if (sample.revision !== revision) return { status: 'cancelled' };
      }
      const result = read(workId);
      if (!['ok', 'missing'].includes(result.status)) return result;
      const current = result.work;
      const meta = metadata(info, origin);
      if (!sample) {
        if (!current) return { status: 'unchanged' };
        const relationships = current.relationships ?? meta.relationships;
        const oneShot = meta.oneShot ?? current.oneShot;
        const finalChapterId = meta.finalChapterId === undefined ? current.finalChapterId : meta.finalChapterId;
        if (relationships === current.relationships && oneShot === current.oneShot && finalChapterId === current.finalChapterId)
          return { status: 'unchanged' };
        return write({ ...current, relationships, oneShot, finalChapterId });
      }
      if (sample.existed && !current) return { status: 'cancelled' };
      const item = position(sample.key, sample.position);
      if (!item?.updatedAt) return { status: 'invalid' };
      if (time(current?.positions[sample.key]) >= item.updatedAt) return { status: 'stale' };
      return write(merge(current, { workId, firstSavedAt: item.updatedAt, ...meta, positions: { [sample.key]: item } }));
    }

    // A closing page may disappear before its lock callback runs.
    function checkpoint(workId, sample, info, writePromise) {
      try {
        const revision = clearRevision();
        if (revision === undefined || sample.revision === undefined) return { status: 'blocked' };
        if (sample.revision !== revision) return { status: 'cancelled' };
        const key = PENDING_PREFIX + workId + ':' + crypto.randomUUID();
        env.localStorage.setItem(key, JSON.stringify({ sample, info: metadata(info, origin) }));
        writePromise.then(result => {
          if (result.status === 'saved' || result.status === 'stale') {
            try { env.localStorage.removeItem(key); } catch { /* Retry on next open. */ }
          }
        });
        return { status: 'ok' };
      } catch (error) { return failure(error); }
    }

    function recover(pending, signal) {
      return locked(() => {
        let status = 'ok';
        for (const key of pending) {
          const workId = key.slice(PENDING_PREFIX.length).split(':')[0];
          if (!id(workId)) continue;
          const raw = env.localStorage.getItem(key);
          if (raw === null) {
            update(workId, read(workId));
            continue;
          }
          let entry;
          try { entry = JSON.parse(raw); } catch { status = 'corrupt'; continue; }
          if (typeof entry?.sample?.existed !== 'boolean' || !validKey(entry.sample.key)) {
            status = 'corrupt';
            continue;
          }
          const result = commit(workId, entry.sample, entry.info);
          if (['saved', 'stale', 'cancelled'].includes(result.status)) {
            env.localStorage.removeItem(key);
            if (result.status !== 'saved') update(workId, read(workId));
          } else status = result.status;
        }
        return { status };
      }, signal);
    }

    function approve(target, expiresAt) {
      const { workId, positionKey, path, search, updatedAt } = target ?? {};
      const value = { workId, positionKey, path, search, updatedAt, expiresAt };
      try {
        env.sessionStorage.removeItem(RESUME_KEY);
        if (!validApproval(value)) return { status: 'invalid' };
        env.sessionStorage.setItem(RESUME_KEY, JSON.stringify(value));
        return { status: 'ok' };
      } catch (error) { return failure(error); }
    }

    function takeApproval() {
      let raw;
      try {
        raw = env.sessionStorage.getItem(RESUME_KEY);
        if (raw === null) return { status: 'missing' };
        env.sessionStorage.removeItem(RESUME_KEY);
      } catch (error) { return failure(error); }
      let target;
      try { target = JSON.parse(raw); } catch { return { status: 'invalid' }; }
      return validApproval(target) ? { status: 'ok', target } : { status: 'invalid' };
    }

    function exportData(now) {
      return locked(() => {
        const works = [];
        const { ids, pending } = scan();
        if (pending.length) return { status: 'pending' };
        if (ids.size > MAX_BACKUP_WORKS) return { status: 'too-many' };
        for (const workId of ids) {
          const result = read(workId);
          if (!result.work) return { status: result.status, workId };
          works.push(result.work);
        }
        const exportedAt = new Date(now).toISOString();
        const encode = new TextEncoder();
        const serialize = () => JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt, works }, null, 2);
        let json = serialize();
        let size = encode.encode(json).length;
        let omitted = 0;
        if (size > MAX_BACKUP_BYTES) {
          works.sort((a, b) => (a.firstSavedAt ?? '').localeCompare(b.firstSavedAt ?? '') ||
            a.workId.localeCompare(b.workId));
          while (size > MAX_BACKUP_BYTES && omitted < works.length - 1) {
            // Each work is indented four spaces inside the array and followed by a comma and newline.
            const entry = '    ' + JSON.stringify(works[omitted++], null, 2).replaceAll('\n', '\n    ');
            size -= encode.encode(entry).length + 2;
          }
          works.splice(0, omitted);
          json = serialize();
          size = encode.encode(json).length;
          if (size > MAX_BACKUP_BYTES) return { status: 'too-large', size };
        }
        return { status: 'ok', json, size, count: works.length, omitted };
      }, undefined, true);
    }

    async function importData(file, signal) {
      if (file.size > MAX_BACKUP_BYTES) return { status: 'too-large' };
      let data;
      try { data = JSON.parse(await file.text()); }
      catch (error) { return { status: error instanceof SyntaxError ? 'invalid' : 'file-error' }; }
      if (data?.format !== BACKUP_FORMAT || data.version !== BACKUP_VERSION ||
          !timestamp(data.exportedAt) || !Array.isArray(data.works)) return { status: 'invalid' };
      if (data.works.length > MAX_BACKUP_WORKS) return { status: 'too-many' };
      const pending = new Map();
      const counts = { changed: 0, unchanged: 0, invalid: 0, invalidPositions: 0, failed: 0, unprocessed: 0, errors: [] };
      for (const value of data.works) {
        const work = normalize(value, origin, counts);
        if (!work) counts.invalid++;
        else pending.set(work.workId, merge(pending.get(work.workId), work));
      }
      return locked(() => {
        counts.unprocessed = pending.size;
        for (const [workId, incoming] of pending) {
          counts.unprocessed--;
          let result = read(workId);
          if (result.work || result.status === 'missing') {
            const next = merge(result.work, incoming);
            if (JSON.stringify(next) === JSON.stringify(result.work)) {
              counts.unchanged++;
              continue;
            }
            try { result = write(next); } catch (error) { result = failure(error); }
          }
          if (result.status === 'saved') counts.changed++;
          else {
            counts.failed++;
            counts.errors.push({ workId, status: result.status });
            if (result.status === 'quota' || result.status === 'blocked')
              return { status: result.status, ...counts };
          }
        }
        return { status: counts.failed || counts.invalid || counts.invalidPositions ? 'partial' : 'ok', ...counts };
      }, signal);
    }

    function clear(signal) {
      return locked(() => {
        const removed = [], remaining = [], errors = [];
        for (const area of ['localStorage', 'sessionStorage']) {
          try {
            const storage = env[area];
            const revisionKey = area === 'localStorage' ? CLEAR_REVISION : null;
            for (const key of storageKeys(storage)) {
              if (key === revisionKey) continue;
              try {
                storage.removeItem(key);
                removed.push({ area, key });
              } catch (error) { errors.push({ area, key, error }); }
            }
            if (revisionKey) {
              const revision = crypto.randomUUID();
              storage.setItem(revisionKey, revision);
              if (storage.getItem(revisionKey) !== revision) errors.push({ area, key: revisionKey });
            }
            for (const key of storageKeys(storage))
              if (key !== revisionKey) remaining.push({ area, key });
          } catch (error) { errors.push({ area, error }); }
        }
        reload();
        return { status: errors.length || remaining.length ? 'partial' : 'ok', removed, remaining, errors };
      }, signal);
    }

    return { open, summaries, read, clearRevision, save, checkpoint, approve, takeApproval, exportData, importData, clear };
  }

  function createView(document) {
    function createProgressWidgetStyle() {
      const style = document.createElement("style");
      style.textContent = `
      :host { all:initial; } [hidden] { display:none !important; }
      #ao3-last-read-widget { --text:#242121; --panel:#fff; --border:#c9c9c9; --header:#f8f8f8; --accent:#7b1113; --muted:#3f3f3f; --button:#fff; --button-text:#222; --button-border:#b9b9b9; --blue-title:#153f73; --blue-link:#183e72; --blue-border:#cfdbea; --blue-bg:#eef4fa; --purple-title:#8b519f; --purple-link:#80508c; --purple-border:#d6c3df; --purple-bg:#f8f2f9; --message:#f8f8f8; --error-bg:#fff5f5; --error-border:#e0b4b4; --error-text:#7b1113; color:var(--text); font:15px/1.4 Arial,sans-serif; }
      .launcher,.panel { position:fixed; z-index:2147483647; }
      .launcher { right:16px; bottom:18px; display:inline-flex; align-items:center; justify-content:center; width:44px; height:44px; padding:0; border:1px solid #8b1820; border-radius:4px; background:#990000; color:#fff; cursor:pointer; box-shadow:0 4px 14px #0004; }
      .launcher-icon { display:block; width:23px; height:23px; stroke:currentColor; }
      .badge { position:absolute; top:-6px; right:-7px; display:inline-flex; align-items:center; justify-content:center; min-width:19px; height:19px; padding:0 4px; border:1px solid #8b1820; border-radius:999px; background:#fff; color:#990000; font:700 11px Arial,sans-serif; }
      .panel { right:16px; bottom:72px; display:flex; flex-direction:column; width:min(480px,calc(100vw - 28px)); max-height:calc(100vh - 96px); overflow:hidden; border:1px solid var(--border); border-radius:4px; background:var(--panel); color:var(--text); box-shadow:0 12px 36px #0004; }
      .header { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:8px 10px; border-bottom:1px solid var(--border); background:var(--header); }
      .header strong { color:var(--accent); font-size:15px; white-space:nowrap; }
      .credit { flex:0 0 auto; padding:5px 10px; border-top:1px solid var(--border); color:var(--text); font-size:11px; font-style:italic; text-align:right; }
      .credit a { color:inherit; text-decoration:none; }
      .actions,.filter-controls,.date-form,.pagination { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
      .button { min-height:29px; padding:0 8px; border:1px solid var(--button-border); border-radius:4px; background:var(--button); color:var(--button-text); font:700 12px Arial,sans-serif; cursor:pointer; }
      .button:hover { border-color:var(--accent); color:var(--accent); }
      .button:disabled { cursor:default; opacity:.5; }
      .body { display:flex; min-height:0; flex-direction:column; overflow:hidden; padding:9px; }
      .filter-controls { margin-bottom:8px; }
      .date-form { width:100%; margin-top:5px; }
      .date-input { flex:1 1 190px; min-width:0; height:29px; padding:0 7px; border:1px solid var(--button-border); border-radius:4px; background:var(--button); color:var(--button-text); font:13px Arial,sans-serif; }
      .list { display:grid; max-height:min(500px,calc(100vh - 280px)); gap:8px; overflow-y:auto; overscroll-behavior:contain; }
      .work-card { overflow:hidden; padding:9px 10px; border:1px solid var(--blue-border); border-radius:3px; background:var(--blue-bg); }
      .work-card.is-purple { border-color:var(--purple-border); background:var(--purple-bg); }
      .work-title { color:var(--blue-title); font-weight:700; text-decoration:none; overflow-wrap:anywhere; }
      .work-card.is-purple .work-title,.work-card.is-purple .metadata a { color:var(--purple-link); }
      .chapter a { color:var(--blue-link); text-decoration:none; }
      .work-card.is-purple .chapter a { color:var(--purple-link); }
      .work-title:hover,a:hover { opacity:.7; }
      .metadata,.chapter,.date { margin-top:4px; color:var(--muted); font-size:12px; overflow-wrap:anywhere; }
      .metadata strong { color:var(--text); }
      .metadata a { color:var(--blue-link); text-decoration:none; font-style:italic; }
      .date { display:block; text-align:right; }
      .progress-row { display:flex; align-items:center; gap:9px; margin-top:7px; font:12px Arial,sans-serif; }
      progress { width:100%; height:9px; accent-color:var(--blue-title); }
      .work-card.is-purple progress { accent-color:var(--purple-title); }
      .message,.filter-note { margin:0 0 7px; padding:7px; border:1px solid var(--border); border-radius:3px; background:var(--message); font-size:12px; }
      .error { border-color:var(--error-border); background:var(--error-bg); color:var(--error-text); }
      .filter-note { border:0; padding:0; color:var(--muted); }
      .empty { margin:0; padding:16px 8px; color:var(--muted); text-align:center; }
      .pagination { justify-content:center; margin-top:9px; font-size:12px; }
      .modal-overlay { position:fixed; inset:0; z-index:2147483647; display:flex; align-items:center; justify-content:center; box-sizing:border-box; padding:20px; background:rgba(0,0,0,.68); }
      .modal-dialog { box-sizing:border-box; width:min(390px,100%); padding:20px; border:1px solid var(--border); border-radius:6px; background:var(--panel); color:var(--text); box-shadow:0 14px 48px #0008; }
      .modal-dialog h2 { margin:0 0 9px; color:var(--accent); font-size:18px; }
      .modal-dialog p { margin:0; line-height:1.5; white-space:pre-line; }
      .modal-actions { display:flex; justify-content:flex-end; gap:8px; margin-top:18px; }
      .modal-danger { border-color:#760000; background:#990000; color:#fff; }
      .modal-danger:hover { border-color:#600; background:#780000; color:#fff; }
      a:focus-visible,button:focus-visible,input:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
      @media(max-width:640px) { .launcher{right:8px;bottom:8px}.panel{right:8px;bottom:60px;width:calc(100vw - 16px);max-height:calc(100vh - 80px)}.header{align-items:flex-start;flex-direction:column}.actions{width:100%}.button{padding:0 6px} }
    `;
      return style;
    }

    function createLauncherIcon() {
      const namespace = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(namespace, "svg");
      svg.setAttribute("class", "launcher-icon");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "2");
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
      svg.setAttribute("aria-hidden", "true");
      ["M12 7v14", "M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"].forEach((pathData) => {
        const path = document.createElementNS(namespace, "path");
        path.setAttribute("d", pathData);
        svg.appendChild(path);
      });
      return svg;
    }

    function el(tag, attrs, ...children) {
      const node = document.createElement(tag);
      for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
      node.append(...children);
      return node;
    }

    function button(label, action, name = '') {
      const node = el('button', { type: 'button', class: ('button ' + name).trim() }, label);
      node.addEventListener('click', action);
      return node;
    }

    function link(href, label, name = '') {
      return el('a', { href, class: name, target: '_blank', rel: 'noopener noreferrer' }, label);
    }

    function card(item) {
      const { workId, href, title, authors, relationships, chapter, updatedAt, date, percent } = item;
      const article = el('article', { class: 'work-card', 'data-work-id': workId }, link(href, title, 'work-title'));
      for (const [label, entries] of [['Author:', authors], ['Relationship:', relationships]]) {
        if (entries?.length === 0) continue;
        const row = el('div', { class: 'metadata' }, el('strong', {}, label), ' ');
        if (!entries) row.append('Not captured');
        else entries.forEach(({ name, href }, i) => row.append(i ? ', ' : '', link(href, name)));
        article.append(row);
      }
      if (chapter) article.append(el('div', { class: 'chapter' }, link(href, chapter)));
      if (date) article.append(el('time', { class: 'date', datetime: updatedAt }, 'Last read: ' + date));
      article.append(el('div', { class: 'progress-row' },
        el('progress', { max: 100, value: percent, 'aria-label': percent + '% read' }),
        el('span', {}, percent + '%')));
      return article;
    }

    const host = el('div', {});
    const shadow = host.attachShadow({ mode: 'open' });
    const root = el('div', { id: 'ao3-last-read-widget' });
    const badge = el('span', { class: 'badge' });
    const launcher = el('button', { class: 'launcher', type: 'button', title: 'Open AO3 Last Read',
      'aria-controls': 'ao3-last-read-panel', 'aria-expanded': false }, createLauncherIcon(), badge);
    const panel = el('section', { id: 'ao3-last-read-panel', class: 'panel', hidden: '',
      role: 'dialog', 'aria-label': 'AO3 Last Read' });
    const input = el('input', { class: 'date-input', type: 'text', placeholder: 'YYYY-MM-DD HH:mm',
      'aria-label': 'Show reading entries since this local date and time' });
    const picker = el('input', { type: 'file', accept: 'application/json,.json', hidden: '' });
    const message = el('p', { class: 'message', role: 'status', hidden: '' });
    const note = el('p', { class: 'filter-note', hidden: '' },
      'Entries without a saved timestamp are excluded while filtering.');
    const list = el('div', { class: 'list' });
    const empty = el('p', { class: 'empty' });
    const pageLabel = el('span', {});
    const queue = [];
    let modal, previousFocus, deferred, callbacks;
    const prev = button('Previous', () => callbacks.onPage(-1), 'previous-button');
    const next = button('Next', () => callbacks.onPage(1), 'next-button');
    const close = button('Close', () => toggle(false), 'close-button');
    const exportButton = button('Export JSON', () => callbacks.onExport(), 'export-button');
    const importButton = button('Import JSON', () => picker.click(), 'import-button');

    function render({ items, number, count, filtered, reset, unavailable }) {
      const top = reset ? 0 : list.scrollTop;
      const focused = shadow.activeElement;
      const article = focused?.closest('.work-card');
      const old = new Map([...list.children].map(node => [node.dataset.workId, node]));
      items.forEach((item, i) => {
        let node = old.get(item.workId);
        const signature = JSON.stringify(item);
        if (node?.signature !== signature) {
          node = card(item);
          node.signature = signature;
        }
        node.classList.toggle('is-purple', i % 2 === 1);
        if (list.children[i] !== node) list.insertBefore(node, list.children[i] ?? null);
      });
      while (list.children.length > items.length) list.lastChild.remove();
      list.hidden = !items.length;
      empty.hidden = !!items.length;
      empty.textContent = unavailable ? 'Reading history unavailable.' :
        filtered ? 'No saved works match this date/time.' : 'No saved reading progress yet.';
      note.hidden = !filtered;
      pageLabel.textContent = 'Page ' + number + ' of ' + count;
      prev.disabled = number <= 1;
      next.disabled = number >= count;
      if (article && shadow.activeElement !== focused) {
        const replacement = [...list.children].find(n => n.dataset.workId === article.dataset.workId);
        const target = [...(replacement?.querySelectorAll('a') ?? [])].find(a => a.href === focused.href);
        (target ?? replacement?.firstChild ?? close).focus({ preventScroll: true });
      } else if (focused === prev && prev.disabled) (next.disabled ? close : next).focus();
      else if (focused === next && next.disabled) (prev.disabled ? close : prev).focus();
      list.scrollTop = top;
    }

    function update(model) {
      if (model.badge !== undefined && badge.textContent !== String(model.badge)) {
        badge.textContent = model.badge;
        launcher.setAttribute('aria-label', 'Open reading list, ' + model.badge + ' unfinished works');
      }
      if (model.history) {
        if (modal) deferred = model.history;
        else render(model.history);
      }
      if (model.message !== undefined) {
        message.textContent = model.message;
        message.hidden = !model.message;
        message.classList.toggle('error', !!model.error);
      }
      if (model.busy !== undefined) {
        exportButton.disabled = model.busy;
        importButton.disabled = model.busy || model.readOnly;
      }
    }

    function toggle(open, returnFocus = true) {
      if (modal || open === !panel.hidden) return;
      const inside = panel.contains(shadow.activeElement);
      panel.hidden = !open;
      launcher.setAttribute('aria-expanded', open);
      if (open) {
        callbacks.onOpen();
        close.focus();
      } else {
        callbacks.onClose();
        if (inside && returnFocus) launcher.focus({ preventScroll: true });
      }
    }

    function ask(options) {
      return new Promise(resolve => {
        queue.push({ options, resolve });
        if (!modal) showNext();
      });
    }

    function showNext() {
      const { title, message, confirmLabel, cancelLabel, danger } = queue[0].options;
      previousFocus ??= shadow.activeElement ?? document.activeElement;
      const confirm = button(confirmLabel, () => finish(true), 'modal-primary' + (danger ? ' modal-danger' : ''));
      const actions = el('div', { class: 'modal-actions' });
      if (cancelLabel) actions.append(button(cancelLabel, () => finish(false)));
      actions.append(confirm);
      modal = el('div', { class: 'modal-overlay' }, el('section', { class: 'modal-dialog',
        role: 'alertdialog', 'aria-modal': true, 'aria-labelledby': 'modal-title', 'aria-describedby': 'modal-message' },
      el('h2', { id: 'modal-title' }, title), el('p', { id: 'modal-message' }, message), actions));
      root.append(modal);
      (danger ? actions.firstChild : confirm).focus();
    }

    function finish(accepted) {
      modal.remove();
      modal = null;
      queue.shift().resolve(accepted);
      if (queue.length) return showNext();
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
      previousFocus = null;
      if (deferred) render(deferred);
      deferred = null;
    }

    function keydown(event) {
      if (event.key === 'Escape' && (modal || !panel.hidden)) {
        event.preventDefault();
        event.stopPropagation();
        if (modal) finish(false);
        else toggle(false);
      } else if (modal && event.key === 'Tab') {
        event.preventDefault();
        const buttons = [...modal.querySelectorAll('button')];
        const i = buttons.indexOf(shadow.activeElement);
        buttons[(i + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
      }
    }

    function mount(actions) {
      callbacks = actions;
      const form = el('form', { class: 'date-form', hidden: '' }, input,
        el('button', { type: 'submit', class: 'button' }, 'Apply'),
        button('Clear', () => { input.value = ''; actions.onReset(); input.focus(); }));
      const trigger = button('Filter by date/time', () => {
        form.hidden = !form.hidden;
        (form.hidden ? trigger : input).focus();
      }, 'filter-trigger');
      form.addEventListener('submit', event => {
        event.preventDefault();
        actions.onApply(input.value);
        input.focus();
      });
      picker.addEventListener('change', () => {
        const file = picker.files[0];
        picker.value = '';
        if (file) actions.onImport(file);
      });
      launcher.addEventListener('click', () => toggle(panel.hidden));
      panel.append(el('header', { class: 'header' }, el('strong', {}, 'AO3 Last Read'),
        el('div', { class: 'actions' }, exportButton, importButton, close)),
      el('div', { class: 'body' }, el('div', { class: 'filter-controls' }, trigger, form),
        message, note, list, empty,
        el('nav', { class: 'pagination', 'aria-label': 'Reading history pages' }, prev, pageLabel, next)),
      el('footer', { class: 'credit' }, 'Code by ', link('https://github.com/phairiceismyotp', 'phairiceismyotp')));
      root.append(launcher, panel);
      shadow.append(createProgressWidgetStyle(), root, picker);
      document.documentElement.append(host);
      const outside = event => { if (!event.composedPath().includes(host)) toggle(false, false); };
      document.addEventListener('click', outside, true);
      document.addEventListener('keydown', keydown, true);
      for (const type of ['keydown', 'wheel', 'touchmove', 'pointerdown'])
        shadow.addEventListener(type, event => event.stopPropagation());
      return () => {
        document.removeEventListener('click', outside, true);
        document.removeEventListener('keydown', keydown, true);
        host.remove();
        for (const pending of queue.splice(0)) pending.resolve(false);
      };
    }

    function download(json, filename) {
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      try { el('a', { href: url, download: filename }).click(); }
      finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    }

    return { mount, update, ask, download };
  }

  const COMPLETION_THRESHOLD = 0.95;
  const PAGE_SIZE = 20;
  const SAVE_DELAY_MS = 1_000;
  const RESUME_TTL_MS = 60_000;
  const INITIAL_LAYOUT_DELAY_MS = 250;
  const LAYOUT_STABLE_MS = 1_000;
  const LAYOUT_TIMEOUT_MS = 10_000;

  const active = new WeakMap();
  const scrollKeys = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

  function redirectKey(page, latest) {
    if (!latest || page.route === 'full' || latest.key === page.key) return null;
    if (latest.key !== 'full' && !latest.key.startsWith('chapter:')) return null;
    if (page.route === 'chapter' && latest.position.progress >= COMPLETION_THRESHOLD) return null;
    return latest.key;
  }

  function approved(target, page, position) {
    return target && target.expiresAt > Date.now() && target.workId === page.workId &&
      target.path === page.path && target.search === page.search && target.positionKey === page.key &&
      position?.updatedAt && position.updatedAt === target.updatedAt;
  }

  function unfinished(summary) {
    return Number(!!summary && ((summary.key.startsWith('chapter:') && !summary.oneShot &&
      summary.key !== 'chapter:' + summary.finalChapterId) ||
      summary.position.progress < COMPLETION_THRESHOLD));
  }

  function chapterLabel(key, position) {
    if (key === 'full') return 'Entire Work';
    const { chapterTitle, chapterNumber } = position;
    if (!chapterNumber) return chapterTitle || (key.startsWith('chapter:') ? 'Chapter' : '');
    return 'Chapter ' + chapterNumber + (chapterTitle ? ': ' + chapterTitle : '');
  }

  function localTime(text) {
    const match = text.trim().match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/);
    if (!match) return null;
    const [, y, m, d, h, min] = match.map(Number);
    const date = new Date(y, m - 1, d, h, min);
    return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d &&
      date.getHours() === h && date.getMinutes() === min ? date.toISOString() : null;
  }

  function start(win, doc, registerMenu, {
    view, adapter = Page, repository = createRepository(win),
  } = {}) {
    if (active.has(win)) return active.get(win);
    view ??= createView(doc);
    const listeners = new AbortController();
    let writes = new AbortController();
    let stopped = false, paused = false, generation = 0;
    let pending, saving, savingSample, saveTimer, lastIntent = null, saveId = 0;
    let cancelRestore, clearing = false;
    let phase = 'initial';
    const update = model => { if (!stopped) view.update(model); };
    const approval = repository.takeApproval();
    const initial = repository.open(win.location.origin, changed);
    let page = adapter.inspect(win.location.href, doc);
    let hash = win.location.hash;
    let readable = page.status === 'ok';
    let total = initial.summaries?.length ?? null;
    let latest = initial.summaries?.find(item => item.workId === page.workId);
    let current = null;
    let writable = !initial.readOnly && total !== null;
    const countUnfinished = works => works?.reduce((sum, entry) => sum + unfinished(entry), 0) ?? null;
    let badge = countUnfinished(initial.summaries);
    let opened = false, busy = false, pageNumber = 1, since = null;
    let recovery;
    const samePage = () => win.location.pathname === page.path && win.location.search === page.search;
    const valid = token => !stopped && !paused && generation === token;
    const listen = (target, event, fn) =>
      target.addEventListener(event, fn, { signal: listeners.signal, passive: true });

    function history(reset = false) {
      if (!opened || busy || clearing) return;
      let works = total === null ? [] : repository.summaries();
      if (since) works = works.filter(s => s.position.updatedAt && s.position.updatedAt >= since);
      const count = Math.max(1, Math.ceil(works.length / PAGE_SIZE));
      pageNumber = Math.max(1, Math.min(pageNumber, count));
      const offset = (pageNumber - 1) * PAGE_SIZE;
      const items = works.slice(offset, offset + PAGE_SIZE).map(s => {
        const { key, position, workId, authors, relationships } = s;
        const { updatedAt } = position;
        return { workId, authors, relationships, updatedAt,
          title: s.workTitle || 'AO3 Work #' + workId, href: adapter.workUrl(workId, key),
          chapter: chapterLabel(key, position), percent: Math.round(position.progress * 100),
          date: updatedAt && new Date(updatedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }),
        };
      });
      update({ history: { items, number: pageNumber, count, filtered: !!since, reset, unavailable: total === null } });
    }

    function filter(text) {
      const value = text === null ? null : localTime(text);
      if (text !== null && !value)
        return update({ message: 'Error: enter a valid date and time as YYYY-MM-DD HH:mm.', error: true });
      since = value;
      pageNumber = 1;
      update({ message: '' });
      history(true);
    }

    async function transfer(file) {
      if (busy || clearing || stopped || (file && !writable)) return;
      busy = true;
      update({ busy });
      try {
        if (!file) {
          if (recovery) await recovery;
          if (stopped) return;
          flush();
          const result = await saving;
          if (stopped) return;
          if (result && !['saved', 'stale'].includes(result.status))
            return update({ error: true, message: 'Export stopped. Could not save progress: ' + result.status });
        }
        const now = new Date();
        const result = await (file ? repository.importData(file, listeners.signal) : repository.exportData(now));
        if (stopped) return;
        if (file && result.changed !== undefined) {
          pageNumber = 1;
          update({ error: result.status !== 'ok', message:
            'Import (' + result.status + '): ' + result.changed + ' changed, ' + result.unchanged +
            ' unchanged, ' + result.invalid + ' invalid works, ' + result.invalidPositions +
            ' invalid positions, ' + result.failed + ' failed, ' + result.unprocessed + ' unprocessed.' });
        } else if (!file && result.status === 'ok') {
          view.download(result.json, 'ao3-last-read-export-' + now.toISOString().slice(0, 10) + '.json');
          update({ message: 'Download requested for ' + result.count + ' works.' +
            (result.omitted ? ' Oldest works omitted from backup only: ' + result.omitted + '.' : '') });
        } else {
          const reason = { 'too-large': 'File exceeds 4 MB.', 'too-many': 'More than 10,000 works.',
            pending: 'Pending progress has not been recovered. Reopen AO3 before exporting.',
            invalid: 'Invalid AO3 Last Read file.', corrupt: 'Damaged saved data. Export stopped.' };
          update({ error: true, message: 'Error: ' + (reason[result.status] ?? result.status) });
        }
      } catch (error) {
        update({ error: true, message: 'Error: ' + error.message });
      } finally {
        busy = false;
        update({ busy, readOnly: !writable });
        if (!stopped) history(!!file);
      }
    }

    function setPhase(next) {
      phase = next;
      update({ phase });
    }

    function discard() {
      win.clearTimeout(saveTimer);
      pending = saveTimer = null;
      lastIntent = null;
    }

    function invalidate() {
      generation++;
      if (cancelRestore) finishRestore('cancelled');
      discard();
      writes.abort();
      savingSample = null;
      writes = new AbortController();
      saveId++;
    }

    function storageNotice(status) {
      const message = status !== 'ok' ? 'Storage: ' + status :
        initial.readOnly ? 'Web Locks unavailable. Reading and export only.' : '';
      update({ error: !!message, message });
    }

    function changed(change) {
      if (stopped) return;
      if (change.reset) {
        const wasUnavailable = total === null;
        total = change.summaries?.length ?? null;
        writable = !initial.readOnly && total !== null;
        badge = countUnfinished(change.summaries);
        latest = change.summaries?.find(item => item.workId === page.workId);
        invalidate();
        if (readable) {
          current = latest ? repository.read(page.workId).work?.positions[page.key] : null;
          setPhase(total === null ? 'inactive' : 'reading');
        }
        update({ total, badge: badge ?? '?', latest, current, storage: change.status, save: 'idle',
          busy, readOnly: !writable });
        if (wasUnavailable || change.status !== 'ok') storageNotice(change.status);
        history();
        return;
      }
      const { workId, before, after } = change;
      if (change.status && change.status !== 'corrupt') {
        if (readable && change.workId === page.workId) {
          invalidate();
          setPhase('inactive');
        }
        update({ storage: change.status, error: true, message: 'Storage error: ' + change.status });
        return;
      }
      if (total !== null) {
        total += Number(!!after) - Number(!!before);
        badge += unfinished(after) - unfinished(before);
      }
      if (readable && workId === page.workId) {
        latest = after;
        if (!after) {
          invalidate();
          current = null;
          setPhase(change.status === 'corrupt' ? 'inactive' : 'reading');
          update({ save: 'idle' });
        } else if (phase === 'inactive' && total !== null && samePage()) {
          current = repository.read(workId).work?.positions[page.key] ?? null;
          setPhase('reading');
          update({ storage: 'ok', message: '' });
        } else if (after.key === page.key) {
          if (cancelRestore && current?.updatedAt !== after.position.updatedAt)
            finishRestore('stale');
          current = after.position;
          if (pending && current.updatedAt >= pending.position.updatedAt) {
            discard();
            update({ save: 'stale' });
          }
        }
      }
      if (change.status === 'corrupt')
        update({ storage: change.status, error: true, message: 'Storage error: corrupt' });
      update({ total, badge: badge ?? '?', latest, current, change });
      history();
    }

    function flush() {
      const sample = pending;
      win.clearTimeout(saveTimer);
      pending = saveTimer = null;
      if (!sample || !samePage() || phase !== 'reading') return;
      const { position } = sample;
      const id = ++saveId;
      update({ save: 'saving' });
      const write = repository.save(page.workId, sample, page.metadata, writes.signal);
      saving = write;
      savingSample = sample;
      write.then(result => {
        if (saving === write) saving = savingSample = null;
        if (stopped || paused || id !== saveId || !samePage()) return;
        if (result.status === 'saved' && !(current?.updatedAt > position.updatedAt)) current = position;
        update({ current, save: pending ? 'pending' : result.status, saveResult: result.status });
        if (!['saved', 'stale', 'cancelled'].includes(result.status))
          update({ error: true, message: 'Could not save progress: ' + result.status });
      });
    }

    function flushBeforeExit() {
      flush();
      if (!savingSample) return;
      const result = repository.checkpoint(page.workId, savingSample, page.metadata, saving);
      if (result.status === 'ok' || result.status === 'cancelled') savingSample = null;
      else update({ error: true, message: 'Could not back up pending progress: ' + result.status });
    }

    function intent(event) {
      if (paused || clearing || event.defaultPrevented || !samePage()) return;
      if (event.type === 'keydown' && (!scrollKeys.has(event.key) || event.altKey ||
          event.ctrlKey || event.metaKey || event.target?.isContentEditable ||
          ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(event.target?.tagName))) return;
      if (event.type === 'pointerdown' && event.clientX < doc.documentElement.clientWidth) return;
      if (phase === 'restoring') finishRestore('cancelled');
      if (phase === 'reading') lastIntent = Date.now();
    }

    function scroll() {
      const now = Date.now();
      if (paused || clearing || phase !== 'reading' || lastIntent === null ||
          now - lastIntent > SAVE_DELAY_MS || !samePage() || win.location.hash !== hash) return;
      lastIntent = now;
      const revision = repository.clearRevision();
      const measured = adapter.measure(page, undefined, win.scrollY);
      const point = measured.status === 'ok' && capture(measured);
      if (!point) {
        win.clearTimeout(saveTimer);
        pending = saveTimer = null;
        return update({ save: 'invalid' });
      }
      if (!pending || pending.revision !== revision) {
        win.clearTimeout(saveTimer);
        pending = { key: page.key, existed: !!latest, revision };
        saveTimer = win.setTimeout(flush, SAVE_DELAY_MS);
        update({ save: 'pending' });
      }
      const { chapterId, chapterNumber, chapterTitle } = measured;
      pending.position = { ...point, chapterNumber, chapterTitle, updatedAt: new Date(now).toISOString() };
      if (page.key === 'full') pending.position.chapterId = chapterId;
    }

    function finishRestore(status) {
      cancelRestore?.();
      setPhase('reading');
      update({ restore: status });
      if (!stopped && ['missing', 'ambiguous', 'missing-id', 'timeout'].includes(status))
        view.ask({ type: 'notice', title: 'Saved position not found', confirmLabel: 'OK',
          message: status === 'missing-id' ? 'The saved chapter could not be identified.' :
            status === 'timeout' ? 'The page did not stabilize in time.' :
              'The saved paragraph could not be matched confidently in this version of the work.' });
    }

    function restore(position) {
      if (page.key === 'full' && !position.chapterId && position.progress !== 0)
        return finishRestore('missing-id');
      setPhase('restoring');
      const token = generation;
      const deadline = Date.now() + LAYOUT_TIMEOUT_MS;
      let timer, aligned = false;
      const timeout = win.setTimeout(() => finishRestore('timeout'), LAYOUT_TIMEOUT_MS);
      const stopObserving = adapter.observeLayout(page, schedule);
      cancelRestore = () => {
        cancelRestore = null;
        win.clearTimeout(timer);
        win.clearTimeout(timeout);
        stopObserving();
      };

      function schedule() {
        if (!valid(token) || phase !== 'restoring') return;
        win.clearTimeout(timer);
        timer = win.setTimeout(attempt, INITIAL_LAYOUT_DELAY_MS);
      }

      function attempt(verify = false) {
        if (!valid(token) || phase !== 'restoring') return;
        if (Date.now() >= deadline) return finishRestore('timeout');
        if (!samePage() || win.location.hash) return finishRestore('cancelled');
        if (doc.readyState !== 'complete') return;
        // A different chapter can remain latest while this position changes.
        const fresh = repository.read(page.workId).work?.positions[page.key];
        if (!fresh || fresh.updatedAt !== position.updatedAt) {
          current = fresh ?? null;
          update({ current });
          return finishRestore('stale');
        }
        const m = page.key === 'full' && position.progress === 0
          ? adapter.measureTop(page)
          : adapter.measure(page, page.key === 'full' ? position.chapterId : undefined);
        if (m.status === 'missing-id') return finishRestore('missing-id');
        if (m.status !== 'ok') return schedule();
        const result = resolve(m, position);
        if (!['top', 'found'].includes(result.status)) return finishRestore(result.status);
        const index = result.status === 'top' ? null : result.index;
        const top = index === null ? 0 : Math.min(m.blocks[index].top, m.maxScrollY ?? Infinity);
        const drift = Math.abs(m.scrollY - top) > 1;
        if (verify && !drift) return finishRestore('restored');
        if ((!aligned || drift) && !adapter.align(m, index)) return schedule();
        aligned = true;
        timer = win.setTimeout(() => attempt(true), LAYOUT_STABLE_MS);
      }
      schedule();
    }

    function stay(position) {
      if (latest && writable && ((latest.relationships === null && page.metadata.relationships != null) ||
          (page.metadata.oneShot !== undefined && latest.oneShot !== page.metadata.oneShot) ||
          (page.metadata.finalChapterId !== undefined && latest.finalChapterId !== page.metadata.finalChapterId))) {
        const token = generation;
        repository.save(page.workId, null, page.metadata, writes.signal).then(result => {
          if (valid(token) && !['saved', 'unchanged'].includes(result.status))
            update({ storage: result.status });
        });
      }
      if (position) restore(position);
      else setPhase('reading');
    }

    async function begin() {
      if (recovery) {
        const token = generation;
        await recovery;
        if (!valid(token)) return;
      }
      if (!readable || total === null) return setPhase('inactive');
      if (!latest) return stay();
      const saved = repository.read(page.workId);
      if (!saved.work) {
        update({ storage: saved.status });
        return setPhase(saved.status === 'missing' ? 'reading' : 'inactive');
      }
      current = saved.work.positions[page.key] ?? null;
      update({ current });
      if (page.hash) return stay();
      if (approved(approval.target, page, current)) return stay(current);
      const redirect = redirectKey(page, saved.latest);
      const key = redirect ?? page.key;
      const position = saved.work.positions[key];
      if (!position) return stay();
      const url = redirect && adapter.workUrl(page.workId, redirect, page);
      if (redirect && (!url || url === win.location.href)) {
        update({ redirect: 'invalid' });
        return stay();
      }
      const token = generation;
      setPhase('asking');
      const percent = Math.round(position.progress * 100);
      const yes = await view.ask({ type: redirect ? 'redirect' : 'resume', key, position,
        title: 'Resume reading?', confirmLabel: 'Resume', cancelLabel: 'Stay here',
        message: redirect && page.route === 'chapter'
          ? 'Last read: ' + chapterLabel(key, position) + ' - ' + percent + '%.\nResume from there?'
          : 'Resume your last read position?',
        workId: page.workId, percent });
      if (!valid(token)) return;
      if (!samePage()) return setPhase('inactive');
      if (!yes || win.location.hash) return stay();
      const snapshot = repository.read(page.workId);
      const fresh = snapshot.work?.positions[key];
      if (!fresh || fresh.updatedAt !== position.updatedAt || (redirect && snapshot.latest.key !== key)) {
        update({ restore: 'stale' });
        return stay();
      }
      if (!redirect) return stay(fresh);
      const dest = URL.parse(url);
      if (!dest || dest.origin !== win.location.origin || dest.hash ||
          (dest.pathname === page.path && dest.search === page.search)) {
        update({ redirect: 'invalid' });
        return stay();
      }
      const result = repository.approve({ workId: page.workId, positionKey: key,
        path: dest.pathname, search: dest.search, updatedAt: fresh.updatedAt }, Date.now() + RESUME_TTL_MS);
      if (result.status !== 'ok') update({ approval: result.status, error: true,
        message: 'Resume approval unavailable. Confirm again at the destination.' });
      setPhase('redirecting');
      try {
        if (adapter.replace(url)) return;
      } catch { /* Navigation can be refused by the browser. */ }
      repository.takeApproval();
      update({ redirect: 'failed', error: true, message: 'Could not open the saved chapter.' });
      stay();
    }

    async function clear() {
      if (stopped || clearing || busy || paused || !writable) return;
      clearing = true;
      const token = generation;
      try {
        if (!await view.ask({ type: 'clear', title: 'Clear saved progress?', danger: true,
          message: 'Clear all AO3 Last Read saved data from this browser?',
          confirmLabel: 'Clear data', cancelLabel: 'Cancel' }) || !valid(token)) return;
        invalidate();
        setPhase(readable ? 'reading' : 'inactive');
        const result = await repository.clear(listeners.signal);
        update({ clear: result, save: 'idle' });
        if (!stopped) view.ask({ type: 'notice', confirmLabel: 'OK',
          title: result.status === 'ok' ? 'Data cleared' : 'Clear incomplete',
          message: result.status === 'ok' ? 'Saved works and this tab’s resume approval were cleared.' :
            'Could not verify complete removal: ' + result.status });
      } finally {
        clearing = false;
        if (!stopped) history();
      }
    }

    function stop() {
      if (stopped) return;
      stopped = true;
      invalidate();
      listeners.abort();
      initial.stop();
      adapter.release?.(page);
      unmount?.();
      active.delete(win);
    }

    active.set(win, stop);
    const unmount = view.mount?.({
      onOpen() { opened = true; history(); },
      onClose() { opened = false; },
      onApply: filter, onReset: () => filter(null),
      onPage(delta) { pageNumber += delta; history(true); },
      onImport: transfer, onExport: () => transfer(),
    });
    update({ page, total, latest, current, storage: initial.status, readOnly: !writable,
      busy, badge: badge ?? '?', save: 'idle', restore: 'idle' });
    if (initial.status !== 'ok' || initial.readOnly) storageNotice(initial.status);
    if (initial.recover) {
      recovery = initial.recover(listeners.signal).then(result => {
        recovery = null;
        if (result.status !== 'ok')
          update({ error: true, message: 'Could not recover pending progress: ' + result.status });
      });
    }
    if (registerMenu && !initial.readOnly) registerMenu('AO3 Last Read: Clear all saved data', clear);
    function activate() {
      for (const event of ['wheel', 'touchmove', 'keydown', 'pointerdown']) listen(win, event, intent);
      if (!initial.readOnly) {
        listen(win, 'scroll', scroll);
        listen(doc, 'visibilitychange', () => { if (doc.hidden) flushBeforeExit(); });
      }
      listen(win, 'hashchange', () => {
        hash = win.location.hash;
        if (paused) return;
        flush();
        lastIntent = null;
        generation++;
        if (cancelRestore) finishRestore('cancelled');
        else if (phase === 'asking' || (phase === 'initial' && total !== null)) setPhase('reading');
      });
      listen(win, 'pagehide', () => {
        flushBeforeExit();
        paused = true;
        generation++;
        if (cancelRestore) finishRestore('cancelled');
        discard();
      });
      listen(win, 'pageshow', event => {
        if (event.persisted) paused = false;
      });
      begin().catch(error => {
        if (!stopped) {
          cancelRestore?.();
          setPhase('inactive');
          update({ error });
        }
      });
    }

    if (readable) activate();
    else {
      setPhase('inactive');
      if (page.status === 'missing-content' || page.status === 'ambiguous-content') {
        const stopWaiting = adapter.observeContent(doc, () => {
          if (stopped || readable || !samePage()) return stopWaiting();
          const next = adapter.inspect(win.location.href, doc);
          if (next.status !== 'ok') return;
          stopWaiting();
          page = next;
          readable = true;
          hash = win.location.hash;
          latest = repository.summaries().find(item => item.workId === page.workId);
          update({ page, latest });
          activate();
        }, LAYOUT_TIMEOUT_MS, listeners.signal);
      }
    }
    return stop;
  }

  if (window.top === window) {
    start(window, document, typeof GM_registerMenuCommand === 'function' ? GM_registerMenuCommand : null);
  }

})();
