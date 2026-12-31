import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
// Self-hosted fonts (no CDN), all OFL. Roles are set in styles/tokens.css:
// UnifrakturCook for the app's name, Grenze for D&D headings, Uncial Antiqua for links, tabs and labels,
// IM Fell English for body text.
import '@fontsource/unifrakturcook/700.css';
import '@fontsource/grenze/700.css';
import '@fontsource/grenze/800.css';
import '@fontsource/uncial-antiqua/400.css';
import '@fontsource/im-fell-english/400.css';
import '@fontsource/im-fell-english/400-italic.css';
import './styles/tokens.css';
import './styles/base.css';
// Applies the saved display settings to <html> before the first render.
import './state/displaySettings';
import App from './App';
import { AuthProvider } from './auth/AuthProvider';
import { monitoringConfig, reportError, startMonitoring } from './lib/monitoring';
import { createQueryClient } from './lib/queryClient';

const queryClient = createQueryClient();

// P7-2: errors go to the tracker when the build names one (VITE_SENTRY_DSN); its SDK loads once the page is idle
void startMonitoring(monitoringConfig(import.meta.env));

createRoot(document.getElementById('root')!, {
  // a render error React could not recover from, and one it recovered from by rendering again
  // (React's own console message is kept: these replace it)
  onUncaughtError: error => {
    reportError(error);
    console.error(error);
  },
  onRecoverableError: error => {
    reportError(error);
    console.error(error);
  },
}).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
