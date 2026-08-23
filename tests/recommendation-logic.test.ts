import test from "node:test";
import assert from "node:assert/strict";
import { RecommendationEngine, UserBehaviorProfile } from "../server/routes/recommendations.ts";

test("calculateSimilarityScore logic", () => {
  const engine = RecommendationEngine.getInstance();
  
  const profile: UserBehaviorProfile = {
    user_id: "u1",
    preferred_categories: ["Fiction", "Science"],
    preferred_price_range: { min: 100, max: 1000 },
    preferred_conditions: ["new", "good"],
    location: "Kathmandu",
    search_patterns: [],
    interaction_history: { viewed_books: [], favorited_books: [], purchased_books: [], search_queries: [] },
    behavioral_score: 100 // Maximum weight
  };

  // Perfect match: Category (0.3) + Price (0.2) + Condition (0.2) + Location (0.2) = 0.9
  const perfectBook = {
    category: "Fiction",
    price: 500,
    condition: "new",
    location: "Kathmandu"
  };
  
  const score1 = engine.calculateSimilarityScore(perfectBook, profile);
  assert.ok(Math.abs(score1 - 0.9) < 0.0001, "Score should be close to 0.9");

  // Partial match: Only Category (0.3) = 0.3
  const partialBook = {
    category: "Fiction",
    price: 5000,
    condition: "poor",
    location: "Pokhara"
  };
  const score2 = engine.calculateSimilarityScore(partialBook, profile);
  assert.equal(score2, 0.3);
});

test("calculateSimilarityScore behavioral weighting", () => {
  const engine = RecommendationEngine.getInstance();
  
  const profile: UserBehaviorProfile = {
    user_id: "u1",
    preferred_categories: ["Fiction"],
    preferred_price_range: { min: 0, max: 10000 },
    preferred_conditions: ["new"],
    location: "Kathmandu",
    search_patterns: [],
    interaction_history: { viewed_books: [], favorited_books: [], purchased_books: [], search_queries: [] },
    behavioral_score: 50 // 50% weight
  };

  const book = {
    category: "Fiction",
    price: 500,
    condition: "new",
    location: "Kathmandu"
  };

  // Base score 0.9 * 0.5 = 0.45
  const score = engine.calculateSimilarityScore(book, profile);
  assert.ok(Math.abs(score - 0.45) < 0.0001, "Score should be close to 0.45");
});
