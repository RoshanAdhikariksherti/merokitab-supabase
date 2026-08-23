import test from "node:test";
import assert from "node:assert/strict";
import { AdvancedAnalyticsEngine } from "../server/routes/advanced-analytics.ts";

test("calculateEngagementScore variety bonus", () => {
    const engine = AdvancedAnalyticsEngine.getInstance();
    
    // Low activity
    const events1: any[] = [];
    assert.equal((engine as any).calculateEngagementScore(events1), 0);

    // Diverse, deep interaction (should be high)
    const now = new Date().toISOString();
    const events2 = [
        { event_name: 'book_view', created_at: now },
        { event_name: 'book_favorite', created_at: now },
        { event_name: 'chat_message', created_at: now },
        { event_name: 'search', created_at: now },
        { event_name: 'review_submit', created_at: now }
    ];
    const score2 = (engine as any).calculateEngagementScore(events2);
    assert.ok(score2 > 50, `Score should be high for diverse deep interactions, got ${score2}`);

    // High volume, low variety (capped)
    const events3 = Array(50).fill({ event_name: 'search', created_at: now });
    const score3 = (engine as any).calculateEngagementScore(events3);
    assert.ok(score3 <= 100);
});

test("determineActivityLevel mapping", () => {
    const engine = AdvancedAnalyticsEngine.getInstance();
    assert.equal((engine as any).determineActivityLevel(90), 'very_high');
    assert.equal((engine as any).determineActivityLevel(70), 'high');
    assert.equal((engine as any).determineActivityLevel(50), 'medium');
    assert.equal((engine as any).determineActivityLevel(10), 'low');
});

test("analyzePreferredTimes extraction", () => {
    const engine = AdvancedAnalyticsEngine.getInstance();
    const events = [
        { hour: '14' }, { hour: '14' },
        { hour: '09' }, { hour: '09' }, { hour: '09' },
        { hour: '20' }
    ];
    const preferred = (engine as any).analyzePreferredTimes(events);
    assert.deepEqual(preferred, ['09:00', '14:00', '20:00']);
});
