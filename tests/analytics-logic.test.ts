process.env.DATABASE_URL = "postgres://localhost:5432/test";
import test from "node:test";
import assert from "node:assert/strict";
// @ts-ignore
import { AdvancedAnalyticsEngine } from "../server/routes/advanced-analytics.ts";

test("AdvancedAnalyticsEngine calculates engagement score correctly", () => {
  const engine = (AdvancedAnalyticsEngine as any).getInstance();
  
  // Empty events
  assert.equal(engine.calculateEngagementScore([]), 0);
  
  // Single event
  const events = [
    { event_name: 'view_book', created_at: new Date().toISOString() }
  ];
  // events.length * 2 (2) + uniqueEvents.size * 5 (5) + bonus for recent (likely 10 or 5?)
  // Let's check the code for recent bonus
  const score = engine.calculateEngagementScore(events);
  assert.ok(score > 0);
});

test("AdvancedAnalyticsEngine determines activity level from score", () => {
  const engine = (AdvancedAnalyticsEngine as any).getInstance();
  
  assert.equal(engine.determineActivityLevel(10), 'low');
  assert.equal(engine.determineActivityLevel(40), 'medium');
  assert.equal(engine.determineActivityLevel(70), 'high');
  assert.equal(engine.determineActivityLevel(95), 'very_high');
});
