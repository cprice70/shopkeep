"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";

interface ConnectionStatus {
  connected: boolean;
  serviceUrl?: string;
  subscriptionId?: string;
  connectedAt?: string;
  lastPulledAt?: string | null;
  lastEventAt?: string | null;
  reauthorizationRequiredAt?: string | null;
  stale?: boolean;
  channels?: string[];
}

type FormField = "serviceUrl" | "subscriptionId" | "pullToken" | "signingSecret";

const FORM_FIELDS: { name: FormField; label: string; type: string }[] = [
  { name: "serviceUrl", label: "Service URL", type: "url" },
  { name: "subscriptionId", label: "Subscription ID", type: "text" },
  { name: "pullToken", label: "Pull Token", type: "password" },
  { name: "signingSecret", label: "Signing Secret", type: "password" },
];

interface ConnectFormProps {
  values: Record<FormField, string>;
  onChange: Record<FormField, (value: string) => void>;
  connecting: boolean;
  onSubmit: (e: React.FormEvent) => void;
  submitLabel: string;
}

// Defined at module scope so the inputs keep focus and value across parent re-renders.
function ConnectForm({ values, onChange, connecting, onSubmit, submitLabel }: ConnectFormProps) {
  return (
    <form onSubmit={onSubmit} className="space-y-6">
      <p className="sk-muted">
        Paste the values printed by shop-service&apos;s create-subscription script.
      </p>
      {FORM_FIELDS.map(({ name, label, type }) => (
        <div key={name}>
          <label htmlFor={name} className="sk-label">
            {label}
          </label>
          <input
            type={type}
            id={name}
            required
            value={values[name]}
            onChange={(e) => onChange[name](e.target.value)}
            className="sk-input mt-1"
            disabled={connecting}
          />
        </div>
      ))}
      <button
        type="submit"
        disabled={connecting}
        className="sk-btn sk-btn--primary"
      >
        {connecting ? "Connecting..." : submitLabel}
      </button>
    </form>
  );
}

export default function SyncServiceIntegration() {
  const [connection, setConnection] = useState<ConnectionStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [serviceUrl, setServiceUrl] = useState("");
  const [subscriptionId, setSubscriptionId] = useState("");
  const [pullToken, setPullToken] = useState("");
  const [signingSecret, setSigningSecret] = useState("");

  const fetchConnection = async () => {
    try {
      setLoading(true);
      const response = await fetch("/api/integrations/sync-service/connect");

      if (response.status === 404) {
        setConnection({ connected: false });
        return;
      }
      if (!response.ok) {
        throw new Error("Failed to load sync service connection status");
      }

      setConnection(await response.json());
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchConnection();
  }, []);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnecting(true);

    try {
      const response = await fetch("/api/integrations/sync-service/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ serviceUrl, subscriptionId, pullToken, signingSecret }),
      });

      if (!response.ok) {
        const body = await response.json();
        toast.error(body.error || "Failed to connect sync service");
        return;
      }

      toast.success("Sync service connected");
      setServiceUrl("");
      setSubscriptionId("");
      setPullToken("");
      setSigningSecret("");
      await fetchConnection();
    } catch (err) {
      toast.error("An unexpected error occurred");
    } finally {
      setConnecting(false);
    }
  };

  const formProps = {
    values: { serviceUrl, subscriptionId, pullToken, signingSecret },
    onChange: {
      serviceUrl: setServiceUrl,
      subscriptionId: setSubscriptionId,
      pullToken: setPullToken,
      signingSecret: setSigningSecret,
    },
    connecting,
    onSubmit: handleConnect,
  };

  if (loading) {
    return (
      <div className="sk-card p-6">
        <h3 className="sk-card__title mb-4">Marketplace Sync</h3>
        <p className="sk-muted">Loading...</p>
      </div>
    );
  }

  return (
    <div className="sk-card p-6">
      <div className="mb-4">
        <h3 className="sk-card__title">Marketplace Sync</h3>
        <p className="sk-muted mt-1">Amazon, Etsy and Walmart orders and listings, via the sync service</p>
      </div>

      {connection?.connected ? (
        <div className="space-y-4">
          {connection.reauthorizationRequiredAt && (
            <div className="sk-alert sk-alert--danger">
              <p className="sk-alert__text">
                The sync service rejected this connection&apos;s credentials. Reconnect below.
              </p>
            </div>
          )}
          {!connection.reauthorizationRequiredAt && connection.stale && (
            <div className="sk-alert sk-alert--warning">
              <p className="sk-alert__text">No data has been pulled in over 15 minutes.</p>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <p className="text-xs text-ink-muted">Connected</p>
              <p className="mt-1">
                {connection.connectedAt ? new Date(connection.connectedAt).toLocaleString() : "—"}
              </p>
            </div>
            <div>
              <p className="text-xs text-ink-muted">Last Pulled</p>
              <p className="mt-1">
                {connection.lastPulledAt ? new Date(connection.lastPulledAt).toLocaleString() : "Never"}
              </p>
            </div>
            <div>
              <p className="text-xs text-ink-muted">Last Event</p>
              <p className="mt-1">
                {connection.lastEventAt ? new Date(connection.lastEventAt).toLocaleString() : "Never"}
              </p>
            </div>
            <div>
              <p className="text-xs text-ink-muted">Marketplaces</p>
              <p className="mt-1">
                {connection.channels && connection.channels.length > 0 ? connection.channels.join(", ") : "None yet"}
              </p>
            </div>
          </div>
          {connection.reauthorizationRequiredAt ? (
            <div className="border-t border-border pt-6">
              <h3 className="mb-4 text-base font-semibold">Reconnect</h3>
              <ConnectForm {...formProps} submitLabel="Reconnect Sync Service" />
            </div>
          ) : (
            // A healthy connection can still need new credentials, e.g. moving
            // to a new subscription. Connecting again replaces them and resets
            // the cursor to 0, so the next pull replays the feed.
            <details className="border-t border-border pt-6">
              <summary className="cursor-pointer font-medium">Replace credentials</summary>
              <div className="mt-4">
                <ConnectForm {...formProps} submitLabel="Replace Sync Service Credentials" />
              </div>
            </details>
          )}
        </div>
      ) : (
        <ConnectForm {...formProps} submitLabel="Connect Sync Service" />
      )}
    </div>
  );
}
