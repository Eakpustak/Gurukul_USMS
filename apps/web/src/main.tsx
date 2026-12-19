import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './styles.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider, toast, Toaster, TooltipProvider, useTheme } from '@usms/ui';
import { ApiError } from './lib/api';
import { rememberedColours, rememberedLight } from './lib/school-colours';
import { AuthProvider } from './lib/auth';
import { makeRouter } from './app/router';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
      refetchOnWindowFocus: true,
    },
  },
});
const router = makeRouter(queryClient);

function ThemedToaster() {
  const { resolved } = useTheme();
  return <Toaster theme={resolved} />;
}

const pages = (
  <>
    <RouterProvider router={router} />
    <ThemedToaster />
  </>
);

const render = (app: ReactNode) =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider initialColours={rememberedColours()} initialLight={rememberedLight()}>
          <TooltipProvider>{app}</TooltipProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </StrictMode>,
  );

// Not `isApp`: written out, the website's build leaves this file out altogether.
if (import.meta.env.VITE_APP === 'android') {
  // The phone app (ADR-030): its own storage and a school first, then the same pages.
  void import('./app/native/start').then(
    async ({ startPhone, AppGate, ConnectionGate, PushSetup }) => {
      const phone = await startPhone(router, (e) => toast.error(e.message));
      const go = (path: string) => router.history.push(path);
      render(
        <AppGate phone={phone}>
          <AuthProvider>
            <ConnectionGate>{pages}</ConnectionGate>
            {phone.school ? <PushSetup school={phone.school} go={go} /> : null}
          </AuthProvider>
        </AppGate>,
      );
    },
  );
} else render(<AuthProvider>{pages}</AuthProvider>);
