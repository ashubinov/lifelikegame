// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { renderInRouter } from '@tests/utils/renderRoutes';
import { getAchievementEngine } from '../../achievements/actions';
import { SidebarXp } from './SidebarXp';

let env: AppEnv;

beforeEach(async () => {
  env = await setupAppEnv();
  await getAchievementEngine().syncLevelCosmetics({ silent: true });
});

afterEach(() => {
  env.dispose();
});

describe('SidebarXp', () => {
  it('shows the name, the equipped title, the level and links to the profile', async () => {
    await env.repos.profile.update({ displayName: 'Анна' });
    await renderInRouter(env, <SidebarXp collapsed={false} />);
    expect(await screen.findByText('Анна')).toBeInTheDocument();
    await screen.findByText(/Новичок · Ур\. 1/);
    expect(screen.getByRole('link')).toHaveAttribute('href', '/profile');
    await waitFor(() => {
      expect(document.querySelector('.avatar-frame')).toHaveAttribute('data-frame', 'frame.thin');
    });
  });

  it('follows a title change at once, and drops the title when none is equipped', async () => {
    await renderInRouter(env, <SidebarXp collapsed={false} />);
    await screen.findByText(/Новичок · Ур\. 1/);
    await env.repos.profile.update({ titleId: null });
    await env.queryClient.invalidateQueries({ queryKey: ['profile'] });
    await waitFor(() => {
      expect(screen.queryByText(/Новичок/)).not.toBeInTheDocument();
    });
    expect(screen.getByText('Ур. 1')).toBeInTheDocument();
  });
});
