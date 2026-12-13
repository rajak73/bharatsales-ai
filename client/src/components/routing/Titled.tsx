import { useEffect, type ReactNode } from 'react';
import { usePageTitle } from '../../hooks/usePageTitle';
import { applyRouteMeta } from '../../lib/seo';

/**
 * Sets the document title for a route (replaces Next.js `metadata`), plus
 * the canonical URL, description and robots tag for the current path.
 */
export function Titled({ title, children }: { title?: string; children: ReactNode }) {
  usePageTitle(title);
  useEffect(() => {
    applyRouteMeta(window.location.pathname);
  }, [title]);
  return <>{children}</>;
}
