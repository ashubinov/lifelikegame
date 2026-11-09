// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMemoryAvatarStore, setAvatarStore, type AvatarStore } from '@/services/avatars';
import { setupAppEnv, type AppEnv } from '@tests/utils/renderApp';
import { renderInRouter } from '@tests/utils/renderRoutes';
import { profileActions } from '../actions';
import { AvatarEditor } from './AvatarEditor';

let env: AppEnv;
let store: AvatarStore;

beforeEach(async () => {
  env = await setupAppEnv();
  store = createMemoryAvatarStore();
  setAvatarStore(store);
  URL.createObjectURL = () => 'blob:test';
  URL.revokeObjectURL = () => undefined;
});

afterEach(() => {
  setAvatarStore(undefined);
  env.dispose();
});

const png = (): File =>
  new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'me.png', {
    type: 'image/png',
  });

describe('AvatarEditor', () => {
  it('opens the crop dialog for a real image', async () => {
    const user = userEvent.setup();
    await renderInRouter(env, <AvatarEditor />);
    await user.upload(screen.getByTestId('avatar-file'), png());
    expect(await screen.findByRole('dialog', { name: 'Обрезка аватара' })).toBeInTheDocument();
    // Nothing to save until the cropper has measured the picture.
    expect(screen.getByRole('button', { name: 'Сохранить аватар' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Отмена' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('refuses a file that only pretends to be an image', async () => {
    const user = userEvent.setup({ applyAccept: false });
    await renderInRouter(env, <AvatarEditor />);
    await user.upload(
      screen.getByTestId('avatar-file'),
      new File(['hello'], 'fake.png', { type: 'image/png' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Подойдут PNG, JPG, WebP и GIF.');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('refuses a huge file before decoding it', async () => {
    const user = userEvent.setup({ applyAccept: false });
    await renderInRouter(env, <AvatarEditor />);
    const big = new File([new Uint8Array(1)], 'big.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: 25 * 1024 * 1024 });
    await user.upload(screen.getByTestId('avatar-file'), big);
    expect(await screen.findByRole('alert')).toHaveTextContent('Файл слишком большой');
  });
});

describe('avatar storage actions', () => {
  it('stores a new avatar, points the profile at it and removes the previous file', async () => {
    await profileActions.setAvatar({ bytes: new Uint8Array([1]), extension: 'webp' });
    const first = (await env.repos.profile.get()).avatarPath;
    expect(first).toMatch(/\.webp$/);
    expect(await store.read(first ?? '')).toEqual(new Uint8Array([1]));

    await profileActions.setAvatar({ bytes: new Uint8Array([2]), extension: 'png' });
    const second = (await env.repos.profile.get()).avatarPath;
    expect(second).toMatch(/\.png$/);
    expect(await store.read(first ?? '')).toBeNull();
    expect(await store.read(second ?? '')).toEqual(new Uint8Array([2]));
  });

  it('clears the avatar and deletes the file', async () => {
    await profileActions.setAvatar({ bytes: new Uint8Array([1]), extension: 'webp' });
    const path = (await env.repos.profile.get()).avatarPath ?? '';
    await profileActions.clearAvatar();
    expect((await env.repos.profile.get()).avatarPath).toBeNull();
    expect(await store.read(path)).toBeNull();
  });
});
