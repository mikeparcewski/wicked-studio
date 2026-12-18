import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import { ContainerSignInProvider } from './components/agents/containerSignIn.js';
import { AuthBoundary } from './components/TokenGate.js';
import { installAuthFetch } from './api/authToken.js';
import { askScratchDaemon } from './store/scratchDaemon.js';
import './index.css';

// Team mode: carry the person's token on every call to the daemon (a no-op until a daemon asks for one).
installAuthFetch();
// A recording's throwaway daemon says so (and only it): the recorder's frame then does not disable the composer (S8).
void askScratchDaemon();

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Root element not found');
createRoot(rootEl).render(
  <StrictMode>
    <ErrorBoundary>
      {/* The Agents tab's container sign-in (crew#1006): only seats crew marks `sign_in: 'container'`. */}
      <AuthBoundary>
        <ContainerSignInProvider>
          <App />
        </ContainerSignInProvider>
      </AuthBoundary>
    </ErrorBoundary>
  </StrictMode>,
);
