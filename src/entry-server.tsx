// Build-time only. The prerender plugin (scripts/prerender-plugin.ts) builds this file for Node
// and uses it to write real HTML for every page, so crawlers don't get an empty <body>.
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AppRoutes } from './App';

export { PAGES, NOT_FOUND_META, SITE_URL, absoluteUrl } from '@/lib/site';
export { buildStructuredData } from '@/lib/structured-data';

export const render = (path: string): string =>
  renderToString(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <StaticRouter location={path}>
          <AppRoutes />
        </StaticRouter>
      </TooltipProvider>
    </QueryClientProvider>
  );
