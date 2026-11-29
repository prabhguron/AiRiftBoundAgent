import type { Event } from "./events.js";

export interface EventDetails { description: string; startsAt: string; address: string }
const cache = new Map<string, { expires: number; details: EventDetails }>();
const inflight = new Map<string, Promise<EventDetails | null>>();

export function parseEventDetails(html: string): EventDetails | null {
  let stream = "";
  for (const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    const script = match[1]!.trim();
    const prefix = "self.__next_f.push(";
    if (!script.startsWith(prefix)) continue;
    try {
      const entry = JSON.parse(script.slice(prefix.length).replace(/\);?$/, ""));
      if (entry[0] === 1 && typeof entry[1] === "string") stream += entry[1];
    } catch { /* Ignore unrelated or changed script formats. */ }
  }
  function visit(value: unknown): EventDetails | null {
    if (!value || typeof value !== "object") return null;
    const item = value as Record<string, unknown>;
    if (typeof item.description === "string" && typeof item.date === "string" &&
        typeof item.address === "string" && Number.isFinite(Date.parse(item.date)) &&
        !/^\$[a-z\d]+$/i.test(item.description)) {
      return { description: item.description, startsAt: item.date, address: item.address };
    }
    for (const child of Object.values(item)) {
      const found = visit(child);
      if (found) return found;
    }
    return null;
  }
  for (const line of stream.split("\n")) {
    try {
      const found = visit(JSON.parse(line.slice(line.indexOf(":") + 1)));
      if (found) return found;
    } catch { /* Not every React stream record contains JSON. */ }
  }
  return null;
}

export function rewardDetails(description: string): string {
  return description.split(/\n\s*\n/).filter(paragraph =>
    /reward|priz|promo|booster|\bpack\b|\bpacks\b|store credit|payout|\bwin\b/i.test(paragraph),
  ).join("\n\n");
}

async function fetchDetails(url: string, fetcher: typeof fetch, useCache: boolean): Promise<EventDetails | null> {
  if (useCache) {
    const cached = cache.get(url);
    if (cached && cached.expires > Date.now()) return cached.details;
    const existing = inflight.get(url);
    if (existing) return existing;
  }

  const task = (async (): Promise<EventDetails | null> => {
    try {
      const response = await fetcher(url, { signal: AbortSignal.timeout(6000), redirect: "error" });
      if (!response.ok) return null;
      const parsed = parseEventDetails(await response.text());
      if (!parsed) return null;
      if (useCache) {
        if (cache.size >= 500) cache.delete(cache.keys().next().value!);
        cache.set(url, { details: parsed, expires: Date.now() + 15 * 60 * 1000 });
      }
      return parsed;
    } catch {
      return null;
    } finally {
      if (useCache) inflight.delete(url);
    }
  })();

  if (useCache) inflight.set(url, task);
  return task;
}

export async function enrichEvents(
  events: Event[],
  timeZone: string,
  fetcher: typeof fetch = fetch,
  concurrency = 12,
  useCache = fetcher === fetch,
): Promise<Event[]> {
  const result = [...events];
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone, month: "short", day: "numeric", year: "numeric", weekday: "long",
    hour: "numeric", minute: "2-digit", timeZoneName: "short",
  });
  let cursor = 0;

  async function worker() {
    while (cursor < events.length) {
      const index = cursor++;
      const event = events[index]!;
      let source: EventDetails | null = null;
      try {
        const url = new URL(event.url);
        if (url.origin === "https://playriftbound.com" && /^\/en-US\/events\/[^/]+/.test(url.pathname)) {
          source = await fetchDetails(event.url, fetcher, useCache);
        }
      } catch {
        source = null;
      }

      if (source) {
        result[index] = {
          ...event,
          description: source.description,
          rewards: rewardDetails(source.description),
          startsAt: source.startsAt,
          detailsStatus: "loaded",
          address: source.address,
          date: formatter.format(new Date(source.startsAt)),
        };
      } else {
        result[index] = { ...event, description: "", rewards: "", detailsStatus: "unavailable" };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, events.length) }, worker));
  return result;
}