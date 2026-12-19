import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { AuthProvider } from './lib/auth';
import { BrandEffects } from './lib/brand';
import { applyRememberedTheme } from './lib/theme';
import { applyRememberedSize, applyRememberedView } from './lib/view';
import { ConfirmHost } from './lib/confirm';
import { Toaster } from './lib/toast';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow/latin-700.css';
import './styles.css';
import './design.css';

applyRememberedTheme(); // no colour flash before the user's own theme loads
applyRememberedView();
applyRememberedSize();

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrandEffects />
      <AuthProvider>
        <BrowserRouter>
          <App />
          <Toaster />
          <ConfirmHost />
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
