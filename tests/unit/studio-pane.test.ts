import { describe, expect, it } from "vitest";
import type { RoomMember, RoomMessage } from "../../src/studio/room-types.js";
import { minimumDiagramHeight, stations } from "../../src/studio/handoff-layout.js";
import { canMention, displayName, filterPosts, handoffPages, orderedPosts, plannedLinks, replayFrame, unreadPosts } from "../../src/studio/pane-data.js";

const team: RoomMember[] = [
  { name:"cut", label:"剪辑师", state:"working", model:"local", dependsOn:[], brief:"剪辑", review:false },
  { name:"sound", label:"音效师", state:"waiting", model:"local", dependsOn:[], brief:"配乐", review:false }
];
function post(seq:number, name:string, targets:string[], text=""): RoomMessage {
  return { seq, name, targets, text, at:1000*seq, kind:"message" };
}
const posts = orderedPosts([
  post(1,"coordinator",["cut"],"请剪辑"),
  post(4,"cut",["sound","cut","sound"],"@sound 片尾配乐"),
  post(7,"user",[],"代码示例 `@sound`，邮件 a@cut.dev"),
  post(9,"sound",["cut"],"收到"),
  post(15,"cut",["sound","user"],"验收")
]);

describe("Swarm conversation pane", () => {
  it("centres the diagram on the actual fractional box at 150% scaling", () => {
    const names=["root","graph","modelwire","inventory","verify"];
    for(const [width,height] of [[550.125,424.541687],[550.84375,425.40625]]) {
      const diagram=stations(names,width,height,true);
      const hub=diagram.get("root")!;
      expect(hub.x).toBe(width/2);
      expect(hub.y).toBe(height/2);
      const bottom=diagram.get("verify")!;
      expect(height-bottom.y-bottom.h/2).toBeCloseTo(13);
    }
  });
  it("fits each live or replay page in its reserved space at the minimum width", () => {
    const names=["root","a","b","c","d"];
    for(const detailed of [true,false]) for(let n=0;n<=5;n++) {
      const height=minimumDiagramHeight(n,detailed);
      const nodes=[...stations(names.slice(0,n),286,height,detailed).values()];
      expect(nodes).toHaveLength(n);
      for(const [i,a] of nodes.entries()) {
        expect(a.x-a.w/2).toBeGreaterThanOrEqual(0);
        expect(a.x+a.w/2).toBeLessThanOrEqual(286);
        expect(a.y-a.h/2).toBeGreaterThanOrEqual(0);
        expect(a.y+a.h/2).toBeLessThanOrEqual(height);
        for(const b of nodes.slice(i+1)) {
          expect(Math.abs(a.x-b.x)>(a.w+b.w)/2 || Math.abs(a.y-b.y)>(a.h+b.h)/2).toBe(true);
        }
      }
    }
  });
  it("sorts by board sequence and replaces duplicate posts without double-counting", () => {
    const old=post(2,"user",["sound"],"原始");
    const updated=post(2,"user",["cut"],"修正");
    expect(orderedPosts([old,post(1,"cut",[]),updated])).toEqual([post(1,"cut",[]),updated]);
    expect(old.targets).toEqual(["sound"]);
  });
  it("filters using real recipients and sender, not literal handles in the body", () => {
    expect(filterPosts(posts,team,"","sound").map(m=>m.seq)).toEqual([4,9,15]);
    expect(filterPosts(posts,team,"","sound","from").map(m=>m.seq)).toEqual([9]);
    expect(filterPosts(posts,team,"","sound","to").map(m=>m.seq)).toEqual([4,15]);
  });
  it("combines searchable labels, exact sequence, case insensitive terms and direction", () => {
    expect(filterPosts(posts,team,"#1")).toEqual([posts[0]]);
    expect(filterPosts(posts,team,"剪辑师","sound","from")).toEqual([posts[3]]);
    expect(filterPosts(posts,team,"@SOUND","cut","from")).toEqual([posts[1],posts[4]]);
    expect(filterPosts(posts,team,"片尾")).toEqual([posts[1]]);
  });
  it("counts one delivery per recipient per message and keeps opposite directions separate", () => {
    const {edges}=replayFrame(posts,null);
    expect(edges).toHaveLength(4);
    expect(edges).toContainEqual({from:"cut",to:"sound",count:2,lastSeq:15});
    expect(edges).toContainEqual({from:"sound",to:"cut",count:1,lastSeq:9});
    expect(edges.some(e=>e.from==="user")).toBe(false);
  });
  it("keeps upstream plans separate from deliveries and discards unknown or duplicate endpoints", () => {
    const members = [team[0]!, { ...team[1]!, dependsOn:["cut", "cut", "sound", "unknown"] }];
    expect(plannedLinks(members)).toEqual([{from:"cut",to:"sound"}]);
    expect(replayFrame([post(1,"cut",[],"@sound")],null).edges).toEqual([]);
  });
  it("pages large teams around the lead, keeping both ends of the most recent transfer in view", () => {
    const others = Array.from({length:127}, (_,i) => "worker" + i);
    const links = [{from:"worker126",to:"worker122"},{from:"worker121",to:"worker123"}];
    const pages = handoffPages([...others,"root"],"",links);
    expect(pages[0]).toEqual(["root","worker121","worker122","worker123","worker126"]);
    expect(pages.every(p => p.length <= 5 && p[0] === "root")).toBe(true);
    expect(pages.flatMap(p => p.slice(1)).sort()).toEqual(others.slice().sort());
    const filtered = handoffPages([...others,"root"],"worker121",links);
    expect(filtered[0]?.[0]).toBe("worker121");
    expect(filtered[0]).toContain("worker123");
    expect(handoffPages([], "", [])).toEqual([]);
    expect(handoffPages(["cut","coordinator"],"",[])).toEqual([["coordinator","cut"]]);
    expect(handoffPages(["cut"],"",[])).toEqual([["cut"]]);
  });
  it("pins replay to the requested sequence even if new posts arrive", () => {
    const frame=replayFrame(posts,4);
    expect(frame.index).toBe(1);
    expect(frame.edges).toHaveLength(2);
    expect(frame.people).not.toContain("user");
    expect(replayFrame([...posts,post(18,"user",["cut"])],4)).toEqual(frame);
  });
  it("counts unread items from the available posts, ignoring gaps in the sequence", () => {
    expect(unreadPosts(posts,7).map(m=>m.seq)).toEqual([9,15]);
    expect(unreadPosts(posts,15)).toHaveLength(0);
    expect(replayFrame([],null)).toEqual({people:[],edges:[],current:undefined,index:-1});
  });
  it("enables mentions only for available workers", () => {
    expect(team.map(canMention)).toEqual([true,true]);
    for(const state of ["pending","stopped","killed"] as const) expect(canMention({...team[0],state})).toBe(false);
    expect(canMention(undefined)).toBe(false);
    expect(displayName("coordinator",team)).toBe("主控");
    expect(displayName("user",team)).toBe("你");
    expect(displayName("cut",team)).toBe("剪辑师");
    expect(displayName("unlisted",team)).toBe("unlisted");
  });
});
