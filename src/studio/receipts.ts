import type { RoomMessage } from "./room-types.js";

type Evidence = { basedOn?: number[]; reviewOf?: number; verdict?: "accept" | "revise" };
export type Post = RoomMessage & Evidence;
type Result = "accepted" | "revise" | "pending" | "stale" | "incomplete";
type Entry = {
  delivery: Post;
  review?: Post;
  cause?: Post;
  state: Result;
};

export function nativePost(e: Evidence & {
  by: string; to?: string[]; text: string; kind?: string; at?: number;
}, i: number): Post {
  const { by, to, text, kind, at, basedOn, reviewOf, verdict } = e;
  return { name: by, targets: [...new Set(to)].filter(t => t && t !== by), seq: i+1,
    text, kind: kind || "update", at: at ?? NaN, basedOn, reviewOf, verdict };
}

function interval(first: Post, last: Post) {
  const ms = last.at - first.at;
  return Number.isSafeInteger(first.at) && first.at > 0 && Number.isSafeInteger(last.at)
    && ms >= 0 ? ms : null;
}

// Consume only the visible prefix, in sequence order. A member has one current
// delivery. A verdict is scoped to a specific revision, never to a person.
export function receipts(posts: Post[], roster: { name: string; review?: boolean }[]) {
  const authors = new Map<string,boolean>();
  const seen = new Set<string>();
  for (const m of roster) {
    const id = m.name;
    if (!id.trim() || seen.has(id)) authors.delete(id);
    else authors.set(id, id==="root" || !!m.review);
    seen.add(id);
  }
  const versions = new Map<number, Entry>();
  const current = new Map<string, Entry>();
  let ignored = 0, returns = 0, deliveries = 0;
  for (const p of posts) {
    deliveries += p.targets.length;
    if ((p.kind === "done" || p.reviewOf != null || p.verdict != null) &&
        (!authors.has(p.name) || !p.text.trim() ||
          p.targets.some(id=>!authors.has(id) && id!=="coordinator" && id!=="user"))) {
      ignored++;
      continue;
    }
    if (p.kind === "done") {
      const entry: Entry = { delivery:p, state:"pending" };
      versions.set(p.seq,entry);
      current.set(p.name,entry);
    }
    if (p.reviewOf == null && p.verdict == null) continue;
    const target = versions.get(p.reviewOf!);
    if (p.kind !== "review" || !target || target.delivery.name === p.name ||
        !p.targets.includes(target.delivery.name) || !authors.get(p.name) ||
        (p.verdict !== "accept" && p.verdict !== "revise")) {
      ignored++;
      continue;
    }
    // A requested revision requires a new delivery even if another reviewer agrees.
    if (target.state === "revise") continue;
    if (p.verdict === "revise") returns++;
    target.review = p;
    target.state = p.verdict === "accept" ? "accepted" : "revise";
  }

  // References must point backwards, so transitive invalidation takes one pass.
  for (const entry of versions.values()) {
    const { delivery } = entry;
    if (delivery.basedOn === undefined) continue;
    if (!Array.isArray(delivery.basedOn)) {
      if (entry.state !== "revise") entry.state = "incomplete";
      continue;
    }
    for (const seq of delivery.basedOn) {
      const base = versions.get(seq);
      if (!base || seq >= delivery.seq || base.delivery.name === delivery.name) {
        if (entry.state !== "revise") entry.state = "incomplete";
        break;
      }
      const latest = current.get(base.delivery.name)!;
      if (base !== latest || ["revise","stale","incomplete"].includes(base.state)) {
        if (entry.state !== "revise") entry.state = "stale";
        entry.cause = base !== latest ? latest.delivery : base.cause ?? base.review ?? base.delivery;
        break;
      }
    }
  }
  const rows = [...current.values()].sort((a,b)=>b.delivery.seq-a.delivery.seq);
  // This separate, allowlisted representation is safe to share without names,
  // message bodies, model identifiers, absolute timestamps or file paths.
  const summary = {
    schema: "cswarm-receipts-v1",
    events: posts.length, deliveries, revisions: versions.size, returns, ignored,
    spanMs: posts.length < 2 || posts.some((p,i)=>i>0 && interval(posts[i-1],p)===null)
      ? null : interval(posts[0],posts.at(-1)!),
    accepted: rows.filter(r=>r.state==="accepted").length,
    current: rows.map(({ delivery:d, review, state, cause }) => ({
      seq: d.seq, state, reviewSeq: review?.seq, causeSeq: cause?.seq,
      reviewDelayMs: review ? interval(d,review) : null
    }))
  };
  return { rows, summary };
}
