import type { RoomMember, RoomMessage } from "./room-types.js";

export const messageLabels: Record<string, string> = {
  brief: "分工", contract: "约定", decision: "决定", discovery: "发现", review: "复核",
  blocker: "遇阻", question: "提问", done: "交付", control: "控制", update: "进度", message: "消息"
};

export const memberStates: Record<RoomMember["state"], string> = {
  working: "工作中", waiting: "待命", pending: "待启动", stopped: "已停止", killed: "已移除"
};

export function displayName(name: string, members: RoomMember[]): string {
  if (name === "user") return "你";
  if (name === "coordinator") return "主控";
  if (name === "monitor" && !members.some(m => m.name === name)) return "监控";
  return members.find(m => m.name === name)?.label || name;
}

export function canMention(member: RoomMember | undefined) {
  return member?.state === "working" || member?.state === "waiting";
}

// Use the engine's resolved recipients. Literal handles in code, addresses, and
// old posts mentioning a future teammate must never introduce new edges.
export function orderedPosts(messages: RoomMessage[]) {
  const bySeq = new Map<number, RoomMessage>();
  for (const message of messages) {
    const targets = [...new Set(message.targets)].filter(name => !!name && name !== message.name);
    bySeq.set(message.seq, { ...message, targets });
  }
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

export function filterPosts(
  posts: RoomMessage[], members: RoomMember[], query = "", member = "", direction = "both"
) {
  const text = query.trim().toLowerCase();
  return posts.filter(post => {
    if (member && !((direction !== "to" && post.name === member) ||
      (direction !== "from" && post.targets.includes(member)))) return false;
    if (!text) return true;
    if (/^#\d+$/.test(text)) return post.seq === Number(text.slice(1));
    const people = [post.name, ...post.targets].map(n => "@" + n + " " + displayName(n, members));
    return [post.text, messageLabels[post.kind], ...people].join(" ").toLowerCase().includes(text);
  });
}

export function unreadPosts(posts: RoomMessage[], lastRead: number) {
  return posts.filter(p => p.seq > lastRead);
}

export interface Edge {
  from: string;
  to: string;
  count: number;
  lastSeq: number;
}

/** Upstream -> downstream. A plan doesn't imply that anyone sent a message. */
export function plannedLinks(members: RoomMember[]) {
  const names = new Set(members.map(m => m.name));
  return members.flatMap(m => [...new Set(m.dependsOn)].filter(from =>
    names.has(from) && from !== m.name
  ).map(from => ({ from, to: m.name })));
}

/** Keep a stable hub and up to four readable neighbours, even on a narrow pane.
 * In large teams bring both ends of the latest handoff onto the first page.
 * Filtering makes the selected person's own neighbours the priority. */
export function handoffPages(
  people: string[], selected: string, links: { from: string; to: string }[]
) {
  const hub = [selected, "root", "coordinator"].find(name => people.includes(name)) || people[0];
  if (!hub) return [];
  const others = people.filter(name => name !== hub);
  const priority = new Set<string>();
  if (people.length > 5) {
    for (const { from, to } of links) {
      if (selected && from !== selected && to !== selected) continue;
      if (from !== hub) priority.add(from);
      if (to !== hub && priority.size < 4) priority.add(to);
      if (priority.size >= 4) break;
    }
    others.sort((a, b) => Number(priority.has(b)) - Number(priority.has(a)));
  }
  return Array.from({ length: Math.max(1, Math.ceil(others.length / 4)) },
    (_, index) => [hub, ...others.slice(index * 4, index * 4 + 4)]);
}

/** A replay cursor is a sequence number, never an offset in a rolling window. */
export function replayFrame(messages: RoomMessage[], cursor: number | null) {
  const posts = cursor == null ? messages : messages.filter(p => p.seq <= cursor);
  const edges = new Map<string, Edge>();
  const people = new Set<string>();
  for (const post of posts) {
    people.add(post.name);
    for (const name of post.targets) {
      people.add(name);
      const key = post.name + ">" + name;
      const prev = edges.get(key);
      edges.set(key, { from: post.name, to: name, count: (prev?.count ?? 0) + 1, lastSeq: post.seq });
    }
  }
  return {
    people: [...people], edges: [...edges.values()].sort((a, b) => b.lastSeq - a.lastSeq),
    current: posts.at(-1), index: posts.length - 1
  };
}
