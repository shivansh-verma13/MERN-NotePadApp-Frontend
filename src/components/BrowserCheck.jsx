import { useEffect, useRef, useState } from "react";

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading;

function loadCheck() {
  if (window.turnstile) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      loading = undefined;
      script.remove();
      reject(new Error("Browser check did not load."));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/** The "are you a person" check. Renders nothing when no site key is configured.
 * Each token works once, so raise `attempts` after every submit to get a new one.
 * `onUnavailable` is called when there will be no token at all. */
export default function BrowserCheck({ action, attempts, onToken, onUnavailable }) {
  const siteKey = process.env.REACT_APP_TURNSTILE_SITE_KEY;
  const holder = useRef(null);
  const widget = useRef(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!siteKey) return void onUnavailable?.();
    let gone = false;
    loadCheck().then(() => {
      if (gone) return;
      widget.current = window.turnstile.render(holder.current, {
        sitekey: siteKey,
        action,
        theme: "light",
        size: "flexible",
        callback: onToken,
        "expired-callback": () => onToken(""),
        "error-callback": () => onToken(""),
      });
    }).catch(() => {
      if (gone) return;
      setFailed(true);
      onUnavailable?.();
    });
    return () => {
      gone = true;
      if (widget.current !== null) window.turnstile?.remove(widget.current);
      widget.current = null;
      onToken("");
    };
  }, [siteKey, action, onToken, onUnavailable]);

  useEffect(() => {
    if (!attempts || widget.current === null) return;
    onToken("");
    window.turnstile.reset(widget.current);
  }, [attempts, onToken]);

  if (!siteKey) return null;
  return <div className="bright-check" role="group" aria-label="Browser check">
    <div ref={holder} />
    {failed && <p role="alert">The browser check couldn’t load. Check your connection or content blocker, then reload the page.</p>}
  </div>;
}
