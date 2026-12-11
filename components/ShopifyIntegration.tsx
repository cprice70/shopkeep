"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Alert, Badge, ConfirmDialog } from "@/components/ui";

interface ConnectionStatus {
  shopDomain: string;
  lastSyncedAt: string;
  ordersScopeGranted: boolean;
  ordersBackfilledAt: string | null;
  reauthorizationRequired: boolean;
}

export default function ShopifyIntegration() {
  const [connection, setConnection] = useState<ConnectionStatus | null>(null);
  const [blockedByOtherProvider, setBlockedByOtherProvider] = useState(false);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [shopDomain, setShopDomain] = useState("");
  const [backfillOrders, setBackfillOrders] = useState(true);
  const [fixingChannels, setFixingChannels] = useState(false);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const [confirmingShipStation, setConfirmingShipStation] = useState(false);
  const [disconnectingShipStation, setDisconnectingShipStation] = useState(false);

  const fetchConnection = async () => {
    try {
      setLoading(true);
      const response = await fetch("/api/integrations/shopify/connect");
      const data = await response.json();

      if (response.status === 404) {
        setConnection(null);
        setBlockedByOtherProvider(!!data.blockedByOtherProvider);
        return;
      }

      if (!response.ok) {
        throw new Error("Failed to load Shopify connection status");
      }

      setConnection(data);
      setBlockedByOtherProvider(false);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("shopifyError")) {
      toast.error("Failed to connect Shopify store. Please try again.");
      window.history.replaceState({}, "", window.location.pathname);
    }
    fetchConnection();
  }, []);

  const handleConnect = (e: React.FormEvent) => {
    e.preventDefault();
    setConnecting(true);
    const domain = connection ? connection.shopDomain : shopDomain;
    window.location.href = `/api/integrations/shopify/oauth/start?shopDomain=${encodeURIComponent(domain)}&backfillOrders=${backfillOrders ? "1" : "0"}`;
  };

  const handleFixChannels = async () => {
    setFixingChannels(true);

    try {
      const response = await fetch("/api/integrations/shopify/backfill-channels", { method: "POST" });

      if (!response.ok) {
        const body = await response.json();
        toast.error(body.error || "Failed to fix order channels");
        return;
      }

      const { checked, updated } = await response.json();
      toast.success(`Checked ${checked} orders, fixed ${updated} with the wrong channel`);
    } catch (err) {
      toast.error("An unexpected error occurred");
    } finally {
      setFixingChannels(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);

    try {
      const response = await fetch("/api/integrations/shopify/disconnect", { method: "POST" });

      if (!response.ok) {
        const body = await response.json();
        toast.error(body.error || "Failed to disconnect Shopify store");
        return;
      }

      toast.success("Shopify store disconnected");
      setConnection(null);
    } catch (err) {
      toast.error("An unexpected error occurred");
    } finally {
      setDisconnecting(false);
      setConfirmingDisconnect(false);
    }
  };

  // ShipStation is retired and has no card of its own; a leftover connection can only be cleared from here.
  const handleDisconnectShipStation = async () => {
    setDisconnectingShipStation(true);
    try {
      const response = await fetch("/api/integrations/shipstation/disconnect", { method: "POST" });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        toast.error(body.error || "Couldn't disconnect ShipStation. Try again.");
        return;
      }
      toast.success("ShipStation disconnected");
      await fetchConnection();
    } catch {
      toast.error("Couldn't disconnect ShipStation. Try again.");
    } finally {
      setDisconnectingShipStation(false);
      setConfirmingShipStation(false);
    }
  };

  if (loading) {
    return (
      <div className="sk-card p-6">
        <h3 className="sk-card__title mb-4">Shopify</h3>
        <p className="sk-muted">Loading connection...</p>
      </div>
    );
  }

  if (blockedByOtherProvider) {
    return (
      <div className="sk-card p-6">
        <div className="mb-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="sk-card__title">Shopify</h3>
            <Badge>Not connected</Badge>
          </div>
          <p className="sk-muted mt-1">Keeps your product catalog and orders in step with your Shopify store.</p>
        </div>
        <Alert
          tone="warning"
          action={
            <button
              type="button"
              className="sk-btn sk-btn--secondary sk-btn--sm"
              onClick={() => setConfirmingShipStation(true)}
              disabled={disconnectingShipStation}
            >
              Disconnect ShipStation
            </button>
          }
        >
          An old ShipStation connection is still on file for order sync. Disconnect it to connect Shopify.
        </Alert>
        <ConfirmDialog
          open={confirmingShipStation}
          destructive
          busy={disconnectingShipStation}
          title="Disconnect ShipStation?"
          body="Orders already synced from ShipStation stay, but won't update anymore."
          confirmLabel="Disconnect ShipStation"
          cancelLabel="Keep connected"
          onConfirm={handleDisconnectShipStation}
          onCancel={() => setConfirmingShipStation(false)}
        />
      </div>
    );
  }

  const needsReconnect = connection !== null && (connection.reauthorizationRequired || !connection.ordersScopeGranted);

  return (
    <div className="sk-card p-6">
      <div className="mb-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="sk-card__title">Shopify</h3>
          {connection && !needsReconnect ? (
            <Badge tone="success">Connected</Badge>
          ) : needsReconnect ? (
            <Badge tone="warning">Reconnect needed</Badge>
          ) : (
            <Badge>Not connected</Badge>
          )}
        </div>
        <p className="sk-muted mt-1">Keeps your product catalog and orders in step with your Shopify store.</p>
      </div>

      <ConfirmDialog
        open={confirmingDisconnect}
        destructive
        busy={disconnecting}
        title="Disconnect this Shopify store?"
        body="Already-synced products will stay, but won't update anymore."
        confirmLabel="Disconnect store"
        cancelLabel="Keep connected"
        onConfirm={handleDisconnect}
        onCancel={() => setConfirmingDisconnect(false)}
      />

      {connection && !needsReconnect ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <p className="text-xs text-ink-muted">Store</p>
              <p className="sk-mono mt-1">{connection.shopDomain}</p>
            </div>
            <div>
              <p className="text-xs text-ink-muted">Last product sync</p>
              <p className="mt-1">{new Date(connection.lastSyncedAt).toLocaleString()}</p>
            </div>
          </div>
          <div className="flex gap-3">
            <button
              onClick={() => setConfirmingDisconnect(true)}
              disabled={disconnecting}
              className="sk-btn sk-btn--ghost"
            >
              {disconnecting ? "Disconnecting..." : "Disconnect"}
            </button>
            {connection.ordersScopeGranted && (
              <button
                onClick={handleFixChannels}
                disabled={fixingChannels}
                className="sk-btn sk-btn--secondary"
              >
                {fixingChannels ? "Fixing..." : "Fix order channels"}
              </button>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={handleConnect} className="space-y-6">
          {needsReconnect && connection ? (
            <div className="sk-alert sk-alert--warning">
              <p className="sk-alert__text">
                {connection.reauthorizationRequired ? (
                  <>
                    Shopify access for <strong>{connection.shopDomain}</strong> has expired. Reconnect to resume
                    syncing.
                  </>
                ) : (
                  <>
                    Reconnect <strong>{connection.shopDomain}</strong> to enable order sync.
                  </>
                )}
              </p>
            </div>
          ) : (
            <div>
              <label htmlFor="shopDomain" className="sk-label">
                Store domain
              </label>
              <input
                type="text"
                id="shopDomain"
                name="shopDomain"
                required
                value={shopDomain}
                onChange={(e) => setShopDomain(e.target.value)}
                className="sk-input mt-1"
                placeholder="my-shop.myshopify.com"
                disabled={connecting}
              />
            </div>
          )}

          {!connection?.ordersBackfilledAt && (
            <div className="flex items-center">
              <input
                type="checkbox"
                id="backfillOrders"
                checked={backfillOrders}
                onChange={(e) => setBackfillOrders(e.target.checked)}
                disabled={connecting}
                className="h-4 w-4 accent-accent"
              />
              <label htmlFor="backfillOrders" className="ml-2">
                Backfill orders since July 2, 2026
              </label>
            </div>
          )}

          <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            disabled={connecting}
            className="sk-btn sk-btn--primary"
          >
            {connecting ? "Redirecting..." : needsReconnect ? "Reconnect" : "Connect with Shopify"}
          </button>

          {needsReconnect && (
            <button
              type="button"
              onClick={() => setConfirmingDisconnect(true)}
              disabled={disconnecting}
              className="sk-btn sk-btn--ghost"
            >
              {disconnecting ? "Disconnecting..." : "Disconnect"}
            </button>
          )}
          </div>
        </form>
      )}
    </div>
  );
}
