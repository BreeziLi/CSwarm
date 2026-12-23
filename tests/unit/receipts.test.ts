import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { nativePost, receipts, type Post } from "../../src/studio/receipts.js";

const demo = JSON.parse(readFileSync("examples/review.json","utf8"));
const team = demo.members.map((m: {id:string;review?:boolean})=>({name:m.id,review:m.review}));
const messages:Post[] = demo.events.map(nativePost);
const frame=(end:number)=>receipts(messages.slice(0,end),team).summary;
const pair=()=>structuredClone(messages.slice(0,4));
describe("CSwarm versioned receipts",()=>{
  it("replays only the visible prefix and invalidates indirect dependents",()=>{
    expect(frame(5).accepted).toBe(1);
    expect(frame(6).accepted).toBe(2);
    expect(frame(7).current).toMatchObject([
      {seq:7,state:"pending"}, {seq:5,state:"stale",causeSeq:7},{seq:3,state:"stale",causeSeq:7}
    ]);
    expect(frame(9).current.at(-1)).toMatchObject({state:"revise",reviewSeq:9,causeSeq:7});
    expect(frame(10).accepted).toBe(1);
    expect(frame(12)).toMatchObject({revisions:5,accepted:2,returns:1,events:12,deliveries:12,spanMs:285000});
    expect(frame(12).current.at(-1)).toMatchObject({seq:5,state:"stale",causeSeq:10});
  });
  it("keeps a return in force until a new delivery",()=>{
    const p=pair();
    p[3].verdict="revise";
    p.push({...p[3],seq:5,name:"root",verdict:"accept"});
    expect(receipts(p,team).summary).toMatchObject({accepted:0,returns:1});
  });
  it.each([{name:"report"},{name:"data"},{targets:["paper"]},{reviewOf:11},{text:"  "},
    {kind:"update"},{verdict:undefined},{name:"outside"},{targets:["report","outside"]}])("rejects a mismatched review %o", patch=>{
    const p=pair();
    Object.assign(p[3],patch);
    expect(receipts(p,team).summary).toMatchObject({accepted:0,ignored:1});
  });
  it("skips ambiguous authors, blank and unknown deliveries",()=>{
    const p=pair();
    p[2].text=" ";
    expect(receipts(p,team).summary.accepted).toBe(0);
    expect(receipts(pair(),team.filter((m:{name:string})=>m.name!=="report")).summary.accepted).toBe(0);
    expect(receipts(pair(),[...team,...team,...team]).summary.current).toEqual([]);
  });
  it.each([1,3,99])("does not accept missing, forward or non-delivery input #%s", seq=>{
    const p=pair();
    p[2].basedOn=[seq];
    expect(receipts(p,team).summary.current[0].state).toBe("incomplete");
  });
  it("uses null for absent or decreasing time and counts each distinct recipient once",()=>{
    expect(frame(0).spanMs).toBeNull();
    expect(frame(1).spanMs).toBeNull();
    const p=pair();
    p[3].at=p[2].at-1;
    expect(receipts(p,team).summary).toMatchObject({spanMs:null,current:[{reviewDelayMs:null},{}]});
    const m=nativePost({by:"data",to:["data","root","root","report"],text:"private"},0);
    expect(receipts([m,p[1]],team).summary).toMatchObject({spanMs:null,deliveries:3});
  });
  it("shares the same numeric summary with the CLI and omits the original fields",()=>{
    const report=JSON.parse(execFileSync(process.execPath,["dist/native/cswarm/scripts/team.cjs","--report","examples/review.json"],{encoding:"utf8"}));
    expect(report).toEqual(JSON.parse(JSON.stringify(frame(12))));
    expect(JSON.stringify(report)).not.toMatch(/report|audit|样本|1760000|62\.5|paper/);
  });
});
