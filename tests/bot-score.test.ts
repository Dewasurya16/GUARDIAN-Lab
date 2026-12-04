import { describe, expect, it } from "vitest";
import { assessAccountActivity, calculateBotScore, type BotScoreInput } from "@/features/identity-osint/bot-score";
import { summarizeAccountActivity } from "@/lib/tools/account-metrics";
const base: BotScoreInput = { ageDays: 0, postsPerDay: 100, intervalCv: 0, duplicatePercent: 100, sampleSize: 20, windowHours: 24 };
describe("transparent bot score", () => {
  it("scores public social posts but never substitutes GitHub events", () => {
    const now = Date.parse("2026-12-03T00:00:00Z");
    const activity = summarizeAccountActivity({source:"Test",sourceUrl:"https://example.com/user",createdAt:"2025-01-01",timestamps:Array.from({length:30},(_,i)=>new Date(now-i*3600000).toISOString())},now);
    expect(assessAccountActivity(activity).score).toBe(59); // (24*30 + 100*40) / 80
    expect(assessAccountActivity({...activity,sampleKind:"activity_events"}).score).toBeNull();
    expect(assessAccountActivity().score).toBeNull();
    expect(assessAccountActivity({...activity,duplicatePercent:100,duplicateSampleSize:2}).coverage).toBe(80);
  });
  it("counts duplicates only for the exact complete timestamp sample and keeps raw text out of reports", () => {
    const now = Date.parse("2026-12-03T00:00:00Z");
    const posts = Array.from({length:30},(_,i)=>({timestamp:new Date(now-i*3600000).toISOString(),text:i%2 ? "  HELLO   public world  " : "hello public world"}));
    const input = {source:"Test",sourceUrl:"https://example.com/user",timestamps:posts.map(p=>p.timestamp),posts};
    const activity = summarizeAccountActivity(input,now);
    expect(activity.duplicateSampleSize).toBe(30);
    expect(activity.duplicatePercent).toBeCloseTo(96.6667,3);
    expect(JSON.stringify(activity)).not.toContain("public world");
    expect(summarizeAccountActivity({...input,posts:posts.slice(1)},now).duplicatePercent).toBeNull();
    expect(summarizeAccountActivity({...input,posts:posts.map((p,i)=>i===0?{...p,text:undefined}:p)},now).duplicatePercent).toBeNull();
    expect(summarizeAccountActivity({...input,posts:posts.map(p=>({...p,timestamp:new Date(now-100*3600000).toISOString()}))},now).duplicatePercent).toBeNull();
  });
  it("weights parameters correctly", () => {
    expect(calculateBotScore({ ...base, ageDays: 365, postsPerDay: 50, intervalCv: 0.5, duplicatePercent: 25 }).score).toBe(40);
  });
  it("normalizes missing optional evidence", () => {
    expect(calculateBotScore({ ...base, duplicatePercent: null }).score).toBe(100);
    expect(calculateBotScore({ ...base, duplicatePercent: null }).coverage).toBe(80);
    expect(calculateBotScore({ ...base, duplicatePercent: null, ageDays: null }).score).toBeNull();
  });
  it("withholds scores for inadequate samples and timing evidence", () => {
    for (const patch of [{ sampleSize: 19 }, { sampleSize: 20.5 }, { windowHours: 23.9 }, { intervalCv: null }, { postsPerDay: NaN }, { windowHours: Infinity }]) {
      expect(calculateBotScore({ ...base, ...patch }).score).toBeNull();
    }
  });
  it("bounds scores and rejects invalid percentage evidence", () => {
    expect(calculateBotScore({ ...base, postsPerDay: 1000 }).score).toBe(100);
    expect(calculateBotScore({ ...base, ageDays: 500, postsPerDay: 0, intervalCv: 2, duplicatePercent: 0 }).score).toBe(0);
    expect(calculateBotScore({ ...base, duplicatePercent: 101 }).coverage).toBe(80);
  });
  it("uses consistent thresholds", () => {
    expect(calculateBotScore({ ...base, ageDays: 365, postsPerDay: 100, intervalCv: 1, duplicatePercent: 0 }).label).toBe("Indikasi otomatisasi rendah");
    expect(calculateBotScore({ ...base, ageDays: 365, postsPerDay: 100, intervalCv: 0, duplicatePercent: 0 }).label).toBe("Indikasi otomatisasi tinggi");
  });
});
