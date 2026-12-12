// GoatCounter SPA pageviews: the async script in index.html has no_onload,
// so we count each route change here instead of only the first load.
import { useEffect } from "react";
import { useLocation } from "react-router-dom";

declare global {
  interface Window {
    goatcounter?: { count: (opts: { path: string }) => void };
  }
}

// Never counted: admin (internal) and the always-on TV signage boards.
const SKIP = [/^\/admin/, /^\/tv/];

// Send one pageview; retry briefly while //gc.zgo.at/count.js is still loading.
const sendPageview = (path: string) => {
  let tries = 0;
  const attempt = () => {
    if (window.goatcounter) {
      window.goatcounter.count({ path });
    } else if (tries < 10) {
      tries += 1;
      setTimeout(attempt, 250);
    }
  };
  attempt();
};

const GoatCounterPageviews = () => {
  const location = useLocation();

  useEffect(() => {
    if (SKIP.some((re) => re.test(location.pathname))) return;
    sendPageview(location.pathname + location.search);
  }, [location.pathname, location.search]);

  return null;
};

export default GoatCounterPageviews;
