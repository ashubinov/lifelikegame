// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { initI18n } from '@/i18n';
import { ProposalError } from '@/services/ai/applyProposal';
import { useToastStore } from '@/ui/toast/toastStore';
import { reportAiError } from './actions';

beforeAll(async () => {
  await initI18n('ru');
});

afterEach(() => {
  useToastStore.getState().clear();
});

describe('reportAiError', () => {
  it('shows a proposal failure as a toast whose description is plain text', () => {
    reportAiError(new ProposalError('apply_failed', 'Operation 2: database is locked'));
    const [toast] = useToastStore.getState().toasts;
    expect(toast?.kind).toBe('error');
    // An object here ({ description }) crashed the whole screen: React cannot render it.
    expect(typeof toast?.description).toBe('string');
    expect(toast?.description).toContain('database is locked');
  });

  it('prefers the listed problems of a rejected proposal', () => {
    reportAiError(
      new ProposalError('invalid', 'Invalid proposal', ['Task A: no title', 'Goal: x']),
    );
    const [toast] = useToastStore.getState().toasts;
    expect(toast?.description).toBe('Task A: no title\nGoal: x');
  });
});
