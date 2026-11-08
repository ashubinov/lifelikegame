import { describe, expect, it } from 'vitest';
import { goalCompletionXp, milestoneXp, SIZE_FACTOR } from './goals';

describe('milestone XP (docs/04-gamification.md §1.4)', () => {
  it('is 50 × the size factor: small 50, medium 75, large 100, epic 150', () => {
    expect(SIZE_FACTOR).toEqual({ small: 1, medium: 1.5, large: 2, epic: 3 });
    expect(milestoneXp('small', null)).toBe(50);
    expect(milestoneXp('medium', null)).toBe(75);
    expect(milestoneXp('large', null)).toBe(100);
    expect(milestoneXp('epic', null)).toBe(150);
  });

  it('lets a milestone override the amount, even with 0', () => {
    expect(milestoneXp('epic', 20)).toBe(20);
    expect(milestoneXp('epic', 0)).toBe(0);
  });

  it('follows a different base from the settings', () => {
    expect(milestoneXp('medium', null, 40)).toBe(60);
  });
});

describe('goal completion XP', () => {
  it('is 100 / 250 / 500 / 1000 by size', () => {
    expect(goalCompletionXp('small')).toBe(100);
    expect(goalCompletionXp('medium')).toBe(250);
    expect(goalCompletionXp('large')).toBe(500);
    expect(goalCompletionXp('epic')).toBe(1000);
  });

  it('reads a custom table', () => {
    expect(goalCompletionXp('small', { small: 7, medium: 0, large: 0, epic: 0 })).toBe(7);
  });
});
