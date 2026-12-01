import { useEffect, useState } from "react";
import { RefreshCw, WifiOff } from "lucide-react";

export function ConnectivityBanner() {
  const [online, setOnline] = useState(true);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  if (online) return null;

  return (
    <div
      className="border-b border-warn/25 bg-warn/10 px-4 py-3 text-foreground"
      role="status"
      data-print-hide
    >
      <div className="mx-auto flex max-w-6xl items-center gap-3">
        <WifiOff className="h-5 w-5 shrink-0 text-warn" />
        <p className="min-w-0 flex-1 text-sm leading-5">
          You are offline. Your saved prescription remains on this device; live fasting checks need
          a connection.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-warn/25 bg-card text-warn"
          aria-label="Try reconnecting"
          title="Try reconnecting"
        >
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
