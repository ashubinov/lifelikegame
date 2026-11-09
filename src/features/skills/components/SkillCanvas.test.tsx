// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { getI18n } from '@/i18n';
import { TooltipProvider } from '@/ui/Tooltip';
import { getTaskService } from '../../tasks/actions';
import { getSkillService } from '../actions';
import { loadSkillsSnapshot } from '../load';
import { SkillCanvas } from './SkillCanvas';

// React Flow measures the DOM; jsdom has no layout, so give it the few browser APIs it needs.
beforeAll(() => {
  class ResizeObserverStub {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
  Object.assign(globalThis, { ResizeObserver: ResizeObserverStub });
  class DOMMatrixStub {
    m22 = 1;
    constructor(public transform?: string) {}
  }
  Object.assign(globalThis, { DOMMatrixReadOnly: DOMMatrixStub });
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, value: 900 });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, value: 600 });
});

let env: AppEnv;

beforeEach(async () => {
  env = await setupAppEnv();
});

afterEach(() => {
  env.dispose();
});

async function renderCanvas() {
  const skills = getSkillService();
  const tree = await skills.createTree({ name: 'Rust' });
  const syntax = await skills.createSkill(tree.id, { name: 'Синтаксис' });
  const ownership = await skills.createSkill(tree.id, { name: 'Владение', maxLevel: 5 });
  await skills.addEdge(syntax.id, ownership.id, 2);
  const task = await getTaskService().createTask({
    title: 'Читать',
    difficulty: 'hard',
    skills: [{ skillId: ownership.id }],
  });
  await getTaskService().completeTask(task.id);

  const snapshot = await loadSkillsSnapshot(env.repos, { base: 50, growth: 1.3 });
  const view = snapshot.trees[0];
  if (!view) throw new Error('tree missing');
  const result = render(
    <QueryClientProvider client={env.queryClient}>
      <I18nextProvider i18n={getI18n()}>
        <TooltipProvider>
          <div style={{ width: 900, height: 600 }}>
            <SkillCanvas view={view} statuses={snapshot.statuses} />
          </div>
        </TooltipProvider>
      </I18nextProvider>
    </QueryClientProvider>,
  );
  return { ...result, syntax, ownership };
}

describe('SkillCanvas', () => {
  it('draws a node for every skill with its state and level', async () => {
    await renderCanvas();
    expect(
      await screen.findByLabelText('Синтаксис: Доступен, уровень 0 из 10'),
    ).toBeInTheDocument();
    // A locked skill keeps its XP banked and says so.
    const locked = await screen.findByLabelText('Владение: Заблокирован, уровень 0 из 5');
    expect(locked).toHaveAttribute('data-state', 'locked');
    expect(locked).toHaveTextContent('заблокирован · 40 XP в запасе');
  });

  it('only lets nodes be dragged and linked in edit mode', async () => {
    const { container } = await renderCanvas();
    await waitFor(() => {
      expect(container.querySelectorAll('.react-flow__node')).toHaveLength(2);
    });
    const canvas = container.querySelector('.lg-skills');
    expect(canvas).toHaveAttribute('data-edit', 'false');
    const node = container.querySelector('.react-flow__node');
    expect(node?.className).not.toContain('draggable');
  });
});
