import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  Clock3,
  ExternalLink,
  LocateFixed,
  Loader2,
  MailPlus,
  MapPin,
  Navigation,
  Phone,
  ShieldCheck,
} from "lucide-react";

import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import type { NearbyPharmacy } from "@/lib/api";

type Coordinates = { lat: number; lon: number };

export function NearbyPharmacies({
  onPrepareHandoff,
  selectedId,
}: {
  onPrepareHandoff?: (pharmacy: NearbyPharmacy) => void;
  selectedId?: string | null;
} = {}) {
  const [coordinates, setCoordinates] = useState<Coordinates | null>(null);
  const [radius, setRadius] = useState(5000);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const pharmacies = useQuery({
    queryKey: ["nearby-pharmacies", coordinates?.lat, coordinates?.lon, radius],
    queryFn: () => api.nearbyPharmacies(coordinates!.lat, coordinates!.lon, radius),
    enabled: Boolean(coordinates),
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const locate = () => {
    setLocationError(null);
    if (!navigator.geolocation) {
      setLocationError(
        "Location is not available in this browser. You can still contact any pharmacy you already use.",
      );
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoordinates({ lat: position.coords.latitude, lon: position.coords.longitude });
        setLocating(false);
      },
      (error) => {
        setLocating(false);
        setLocationError(
          error.code === error.PERMISSION_DENIED
            ? "Location permission was not granted. Change the site permission in your browser to search nearby."
            : "Your location could not be found. Check your connection and try again.",
        );
      },
      { enableHighAccuracy: false, timeout: 12_000, maximumAge: 5 * 60_000 },
    );
  };

  return (
    <section
      id="nearby-pharmacies"
      className="instrument-panel scroll-mt-24 overflow-hidden rounded-lg bg-card"
    >
      <div className="grid gap-5 border-b border-border bg-secondary/40 px-5 py-5 md:grid-cols-[1fr_auto] md:items-center md:px-6">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <MapPin className="h-5 w-5" />
          </span>
          <div>
            <div className="mono text-[9px] uppercase text-primary">Local support</div>
            <h2 className="mt-1 text-xl font-semibold">Find a pharmacy near you</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
              Share your current location only when you choose. HILAL uses it for this search and
              does not save it to your account.
            </p>
          </div>
        </div>
        <Button onClick={locate} disabled={locating} className="h-11 w-full md:w-auto">
          {locating ? <Loader2 className="animate-spin" /> : <LocateFixed />}
          {coordinates ? "Update my location" : "Use my location"}
        </Button>
      </div>

      {coordinates && (
        <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between md:px-6">
          <div className="flex items-center gap-2 text-xs text-[color:var(--verified)]">
            <ShieldCheck className="h-4 w-4" /> Location received for this search
          </div>
          <div className="grid grid-cols-3 overflow-hidden rounded-md border border-border bg-background">
            {[2000, 5000, 10000].map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setRadius(value)}
                className={`min-h-9 border-s border-border px-3 text-xs font-semibold first:border-s-0 ${
                  radius === value ? "bg-primary text-primary-foreground" : "hover:bg-muted"
                }`}
              >
                {value / 1000} km
              </button>
            ))}
          </div>
        </div>
      )}

      {!coordinates && !locationError && (
        <div className="flex min-h-40 flex-col items-center justify-center px-5 text-center">
          <Navigation className="h-7 w-7 text-primary/45" />
          <p className="mt-3 max-w-md text-sm leading-6 text-muted-foreground">
            Your browser will ask for permission. Nothing is searched until you press the button.
          </p>
        </div>
      )}

      {(locationError || pharmacies.error) && (
        <div className="m-5 rounded-md border border-destructive/20 bg-destructive/5 p-4 text-sm leading-6 text-destructive md:m-6">
          {locationError ??
            "Nearby pharmacy listings are temporarily unavailable. Try again shortly."}
        </div>
      )}

      {pharmacies.isFetching && coordinates && (
        <div className="flex min-h-32 items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin text-primary" /> Checking mapped pharmacies
          nearby
        </div>
      )}

      {!pharmacies.isFetching && pharmacies.data && pharmacies.data.results.length === 0 && (
        <div className="px-5 py-10 text-center text-sm text-muted-foreground">
          No mapped pharmacies were found within {radius / 1000} km. Try a wider search or contact
          your usual pharmacy.
        </div>
      )}

      {!pharmacies.isFetching && pharmacies.data?.results.length ? (
        <div className="divide-y divide-border">
          {pharmacies.data.results.map((pharmacy) => (
            <article
              key={pharmacy.id}
              className="grid gap-4 px-5 py-5 sm:grid-cols-[1fr_auto] sm:items-center md:px-6"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold">{pharmacy.name}</h3>
                  <span className="rounded-md bg-primary/8 px-2 py-1 text-xs font-semibold text-primary">
                    {formatDistance(pharmacy.distance_m)} away
                  </span>
                </div>
                {pharmacy.address && (
                  <p className="mt-2 flex items-start gap-2 text-sm leading-5 text-muted-foreground">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0" /> {pharmacy.address}
                  </p>
                )}
                {pharmacy.opening_hours && (
                  <p className="mt-2 flex items-start gap-2 text-xs leading-5 text-muted-foreground">
                    <Clock3 className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {pharmacy.opening_hours}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2 sm:justify-end">
                {onPrepareHandoff && (
                  <Button
                    type="button"
                    variant={selectedId === pharmacy.id ? "default" : "outline"}
                    size="sm"
                    onClick={() => onPrepareHandoff(pharmacy)}
                  >
                    <MailPlus />
                    {selectedId === pharmacy.id ? "Selected" : "Prepare handoff"}
                  </Button>
                )}
                {pharmacy.phone && (
                  <Button asChild variant="outline" size="sm">
                    <a href={`tel:${pharmacy.phone}`}>
                      <Phone /> Call
                    </a>
                  </Button>
                )}
                <Button asChild size="sm">
                  <a href={pharmacy.map_url} target="_blank" rel="noreferrer">
                    <Navigation /> Open map <ExternalLink />
                  </a>
                </Button>
              </div>
            </article>
          ))}
        </div>
      ) : null}

      {pharmacies.data && (
        <div className="border-t border-border bg-muted/30 px-5 py-3 text-xs leading-5 text-muted-foreground md:px-6">
          {pharmacies.data.notice}{" "}
          <a
            href={pharmacies.data.source_url}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-primary hover:underline"
          >
            Source: {pharmacies.data.source}
          </a>
        </div>
      )}
    </section>
  );
}

function formatDistance(distanceM: number) {
  if (distanceM < 1000) return `${distanceM} m`;
  return `${(distanceM / 1000).toFixed(1)} km`;
}
