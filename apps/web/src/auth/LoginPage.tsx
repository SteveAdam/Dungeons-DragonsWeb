import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { Button, Dice, GameIcon, ICON_PROPS, Input, Paper, type GameIconName } from '../components/ui';
import { supabase } from '../lib/supabase';
import { useAuth } from './authContext';
import { DiscordMark } from './DiscordMark';
import styles from './LoginPage.module.css';
import { signUpErrorText } from './signUpError';

type Mode = 'sign-in' | 'sign-up';

const FEATURES: { icon: GameIconName; title: string; text: string }[] = [
  { icon: 'banner', title: 'Run your table. ', text: 'Maps, fog, the party and the clock in one place.' },
  { icon: 'eye', title: 'Reveal as you go. ', text: 'Players see only what the DM shows them.' },
  { icon: 'campfire', title: 'Play together. ', text: 'Roll, share music and keep the chronicle.' },
];

/** Discord's identify (name, avatar) and guilds (server list). Supabase always adds email on top. */
export const DISCORD_SCOPES = 'identify guilds';

/** An OAuth failure comes back in the address (query or hash) as error_description. */
function oauthErrorFromUrl(): string | null {
  const params = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const error = params.get('error') ?? hash.get('error');
  if (!error) return null;
  return error === 'access_denied'
    ? 'Discord sign-in was cancelled. Try again, or use your email instead.'
    : 'Discord sign-in did not work. Try again, or use your email instead.';
}

export function LoginPage() {
  const { session } = useAuth();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/campaigns';
  const [mode, setMode] = useState<Mode>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(oauthErrorFromUrl);
  const [notice, setNotice] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  if (session) return <Navigate to={from} replace />;

  async function onDiscord() {
    setBusy(true);
    setError(null);
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: 'discord',
      options: { scopes: DISCORD_SCOPES, redirectTo: `${window.location.origin}${from}` },
    });
    // On success the browser is already leaving for Discord.
    if (oauthError) {
      setBusy(false);
      setError('Could not reach Discord. Try again, or use your email instead.');
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const { data, error: authError } =
      mode === 'sign-in'
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password });
    setBusy(false);
    if (authError) {
      setError(
        mode === 'sign-in'
          ? 'That email and password do not match. Try again, or create an account.'
          : signUpErrorText(authError),
      );
      return;
    }
    if (mode === 'sign-up' && !data.session) setNotice('Check your email to confirm the account, then sign in.');
  }

  const signingUp = mode === 'sign-up';
  function switchTo(next: Mode) {
    setMode(next);
    setError(null);
    setNotice(null);
  }

  return (
    <main className={styles.page}>
      <div className={styles.gate}>
        {/* the welcome: what this place is, beside the door in */}
        <section aria-labelledby="welcome-title" className={styles.welcome}>
          <div className={styles.brandRow}>
            <span aria-hidden="true" className={styles.die}>
              <Dice face={20} tone="gold" />
            </span>
            <h2 id="welcome-title" className={styles.brand}>
              D&amp;D Manager
            </h2>
          </div>
          <p className={styles.motto}>Gather the party. Open the chronicle.</p>
          <ul className={styles.features}>
            {FEATURES.map(f => (
              <li key={f.title}>
                <span aria-hidden="true" className={styles.featureIcon}>
                  <GameIcon name={f.icon} />
                </span>
                <span>
                  <strong>{f.title}</strong>
                  {f.text}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <Paper as="section" texture="painted" aria-labelledby="login-title" className={styles.card}>
          <span aria-hidden="true" className={styles.seal}>
            <GameIcon name={signingUp ? 'key' : 'torch'} size="1.6rem" />
          </span>
          <h1 id="login-title" className={styles.title}>
            {signingUp ? 'Join the table' : 'Welcome back'}
          </h1>
          <p className={styles.lead}>
            {signingUp ? 'Make an account to run a campaign or join one.' : 'Sign in to return to your campaigns.'}
          </p>

          <div role="group" aria-label="Sign in or create an account" className={styles.modes}>
            <button type="button" aria-pressed={!signingUp} onClick={() => switchTo('sign-in')}>
              Sign in
            </button>
            <button type="button" aria-pressed={signingUp} onClick={() => switchTo('sign-up')}>
              Create an account
            </button>
          </div>

          <Button onClick={onDiscord} disabled={busy} className={styles.discord}>
            <DiscordMark className={styles.discordMark} />
            Continue with Discord
          </Button>
          <p className={styles.privacy}>
            From Discord we read only your name, avatar and server list. Supabase also asks for your email address,
            which we use only to sign you in. We never read your messages.
          </p>

          <p className={styles.divider}>
            <span>or use your email</span>
          </p>

          <form onSubmit={onSubmit} className={styles.form}>
            <label htmlFor="email">Email</label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
            <label htmlFor="password">Password</label>
            <span className={styles.password}>
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                minLength={6}
                required
                autoComplete={signingUp ? 'new-password' : 'current-password'}
                aria-describedby={signingUp ? 'password-hint' : undefined}
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
              <button
                type="button"
                className={styles.reveal}
                aria-pressed={showPassword}
                aria-label={showPassword ? 'Hide the password' : 'Show the password'}
                onClick={() => setShowPassword(v => !v)}
              >
                {showPassword ? <EyeOff {...ICON_PROPS} /> : <Eye {...ICON_PROPS} />}
              </button>
            </span>
            {signingUp && (
              <p id="password-hint" className={styles.hint}>
                At least 6 characters.
              </p>
            )}
            <Button type="submit" variant={signingUp ? 'primary' : 'iron'} disabled={busy} className={styles.submit}>
              {busy ? 'One moment…' : signingUp ? 'Create account' : 'Sign in with email'}
            </Button>
          </form>
          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className={styles.notice}>
              {notice}
            </p>
          )}
        </Paper>
      </div>
    </main>
  );
}
