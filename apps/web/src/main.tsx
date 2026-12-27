import './lib/zod-setup'; // must stay first
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App';
import { createQueryClient } from './lib/query-client';
import './index.css';

const queryClient = createQueryClient();

// After an update the server has new files with new names. A tab that was open the whole time may
// still ask for an old one (the admin screens are loaded later): then start again with the new ones.
window.addEventListener('vite:preloadError', () => window.location.reload());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
