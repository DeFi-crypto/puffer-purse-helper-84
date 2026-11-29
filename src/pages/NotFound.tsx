import { Link, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { usePageMeta } from "@/hooks/use-page-meta";
import { CREATOR_SLUG, countVisit, lookupCreator, saveRef, welcomeFrom } from "@/lib/creator-ref";

/** "/Emily" or "/emily/" -> "emily"; null for anything that can't be a creator link. */
const creatorSlug = (pathname: string): string | null => {
  const word = pathname.replace(/^\/+|\/+$/g, "").toLowerCase();
  return CREATOR_SLUG.test(word) ? word : null;
};

const NotFound = () => {
  const location = useLocation();
  const navigate = useNavigate();
  usePageMeta(null);

  // Creator links (minnyapparel.com/<creator>) are normally answered before the site loads, by
  // netlify/edge-functions/creator-link.ts. If that didn't happen (local dev, or the function was
  // skipped), a one-word address lands here: check it before calling it a 404.
  const slug = creatorSlug(location.pathname);
  const [checking, setChecking] = useState(slug !== null);

  useEffect(() => {
    if (!slug) {
      setChecking(false);
      return;
    }
    let alive = true;
    setChecking(true);
    lookupCreator(slug).then((creator) => {
      if (!alive) return;
      if (creator) {
        saveRef(creator.slug);
        countVisit(creator.slug);
        welcomeFrom(creator);
        navigate("/", { replace: true });
        return;
      }
      setChecking(false);
    });
    return () => {
      alive = false;
    };
  }, [slug, navigate]);

  useEffect(() => {
    if (checking) return;
    console.error(
      "404 Error: User attempted to access non-existent route:",
      location.pathname
    );
  }, [checking, location.pathname]);

  if (checking) return <div className="min-h-[100svh] bg-background" aria-busy="true" />;

  return (
    <div className="min-h-[100svh] flex items-center justify-center bg-background text-foreground">
      <div className="text-center px-6">
        <div className="tag inline-block mb-3">404</div>
        <h1 className="font-display text-3xl sm:text-5xl mb-3">Page not found</h1>
        <p className="text-muted-foreground mb-6">That page doesn't exist. The purse that turns into a puffer does.</p>
        <Link to="/" className="btn-primary inline-flex items-center justify-center">
          Back to Minny
        </Link>
      </div>
    </div>
  );
};

export default NotFound;
