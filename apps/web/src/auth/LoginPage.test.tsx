import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../lib/supabase';
import { DISCORD_SCOPES, LoginPage } from './LoginPage';

vi.mock('../lib/supabase', () => ({
  supabase: { auth: { signInWithPassword: vi.fn(), signUp: vi.fn(), signInWithOAuth: vi.fn() } },
}));
vi.mock('./authContext', () => ({ useAuth: () => ({ session: null }) }));

// made-up values
const EMAIL = 'rook@example.test';
const SECRET = 'not-a-real-one';

function show() {
  return render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(supabase.auth.signInWithPassword).mockResolvedValue({ data: {}, error: null } as never);
  vi.mocked(supabase.auth.signUp).mockResolvedValue({ data: { session: null }, error: null } as never);
  vi.mocked(supabase.auth.signInWithOAuth).mockResolvedValue({ data: {}, error: null } as never);
});

describe('the sign-in page', () => {
  it('opens on signing in, with the welcome beside it', async () => {
    const user = userEvent.setup();
    show();
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'D&D Manager' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toHaveAttribute('aria-pressed', 'true');

    await user.type(screen.getByLabelText('Email'), EMAIL);
    await user.type(screen.getByLabelText('Password'), SECRET);
    await user.click(screen.getByRole('button', { name: 'Sign in with email' }));
    expect(supabase.auth.signInWithPassword).toHaveBeenCalledWith({ email: EMAIL, password: SECRET });
  });

  it('switches to creating an account, and says to check the email', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('button', { name: 'Create an account' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Join the table' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create an account' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('At least 6 characters.');

    await user.type(screen.getByLabelText('Email'), EMAIL);
    await user.type(screen.getByLabelText('Password'), SECRET);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(supabase.auth.signUp).toHaveBeenCalledWith({ email: EMAIL, password: SECRET });
    expect(await screen.findByRole('status')).toHaveTextContent('Check your email');
  });

  it('shows and hides the password', async () => {
    const user = userEvent.setup();
    show();
    const field = screen.getByLabelText('Password');
    expect(field).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Show the password' }));
    expect(field).toHaveAttribute('type', 'text');
    await user.click(screen.getByRole('button', { name: 'Hide the password' }));
    expect(field).toHaveAttribute('type', 'password');
  });

  it('says plainly when the email and password do not match', async () => {
    vi.mocked(supabase.auth.signInWithPassword).mockResolvedValue({ data: {}, error: new Error('no') } as never);
    const user = userEvent.setup();
    show();
    await user.type(screen.getByLabelText('Email'), EMAIL);
    await user.type(screen.getByLabelText('Password'), SECRET);
    await user.click(screen.getByRole('button', { name: 'Sign in with email' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That email and password do not match');
  });

  it('asks Discord only for the name, avatar and server list', async () => {
    const user = userEvent.setup();
    show();
    const button = screen.getByRole('button', { name: 'Continue with Discord' });
    expect(button.querySelector('svg[aria-hidden="true"] path')).not.toBeNull();
    await user.click(button);
    expect(supabase.auth.signInWithOAuth).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'discord', options: expect.objectContaining({ scopes: DISCORD_SCOPES }) }),
    );
  });
});
