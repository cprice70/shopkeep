"use client";

import { useState, useTransition } from "react";
import toast from "react-hot-toast";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  ChannelBadge,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Select,
  Table,
  Td,
  Th,
} from "@/components/ui";
import { channelLabel } from "@/lib/display-labels";
import { isMoney, isWholeNumber } from "@/lib/form-validate";

export interface ChannelListing {
  id: string;
  channel: string;
  salePrice: string;
  qtyOnHand: number;
  reorderThreshold: number;
  totalSales: number;
  status: string;
}

const CHANNEL_OPTIONS = ["amazon", "etsy", "walmart", "tiktok", "in_person"];

interface ChannelListingsProps {
  productId: string;
  channels: ChannelListing[];
  onChange: () => void;
}

export default function ChannelListings({ productId, channels, onChange }: ChannelListingsProps) {
  const availableChannels = CHANNEL_OPTIONS.filter((c) => !channels.some((listing) => listing.channel === c));

  const [chosenChannel, setChannel] = useState(availableChannels[0] ?? CHANNEL_OPTIONS[0]);
  const [salePrice, setSalePrice] = useState("");
  const [reorderThreshold, setReorderThreshold] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [reorderError, setReorderError] = useState<string | null>(null);
  const [toRemove, setToRemove] = useState<ChannelListing | null>(null);
  const [isPending, startTransition] = useTransition();

  // The chosen channel can become listed after an add; fall back to the first one still free.
  const channel = availableChannels.includes(chosenChannel) ? chosenChannel : availableChannels[0] ?? "";

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const badPrice = isMoney(salePrice) ? null : "Enter a price like 14.50.";
    const badReorder = reorderThreshold.trim() === "" || isWholeNumber(reorderThreshold) ? null : "Enter a whole number, zero or more.";
    setPriceError(badPrice);
    setReorderError(badReorder);
    if (badPrice || badReorder) return;

    startTransition(async () => {
      const response = await fetch(`/api/products/${productId}/channels`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel,
          salePrice: salePrice.trim(),
          qtyOnHand: 0,
          reorderThreshold: Number(reorderThreshold) || 0,
        }),
      });

      if (!response.ok) {
        const body = await response.json();
        setError(body.error || "Couldn't add the listing. Try again.");
        return;
      }

      setSalePrice("");
      setReorderThreshold("");
      onChange();
    });
  };

  const handleUpdateQty = async (listing: ChannelListing, qty: number) => {
    if (qty === listing.qtyOnHand || Number.isNaN(qty)) return;
    setError(null);
    startTransition(async () => {
      const response = await fetch(`/api/products/${productId}/channels?channelId=${listing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ qtyOnHand: qty }),
      });

      if (!response.ok) {
        const body = await response.json();
        setError(body.error || "Couldn't update the quantity. Try again.");
        return;
      }

      onChange();
    });
  };

  const confirmRemove = async () => {
    if (!toRemove) return;
    const listing = toRemove;
    setError(null);
    try {
      const response = await fetch(`/api/products/${productId}/channels?channelId=${listing.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Remove failed");
      toast.success(`${channelLabel(listing.channel)} listing removed`);
      onChange();
    } catch {
      toast.error("Couldn't remove the listing. Try again.");
    } finally {
      setToRemove(null);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Channel listings"
        action={
          <span className="sk-muted" style={{ fontSize: 12 }}>
            Stock counts sync from Shopify
          </span>
        }
      />

      {error ? (
        <div style={{ padding: "16px 16px 0" }}>
          <Alert tone="danger">{error}</Alert>
        </div>
      ) : null}

      {channels.length === 0 ? (
        <EmptyState title="Not listed anywhere yet">Add a listing below for each place you sell this product.</EmptyState>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Channel</Th>
              <Th num>Price</Th>
              <Th num>In stock</Th>
              <Th num>Reorder at</Th>
              <Th num>Sold</Th>
              <Th>Status</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {channels.map((listing) => (
              <tr key={listing.id}>
                <Td>
                  <ChannelBadge channel={listing.channel} />
                </Td>
                <Td num>${listing.salePrice}</Td>
                <Td num>
                  <Input
                    qty
                    key={`${listing.id}-${listing.qtyOnHand}`}
                    defaultValue={listing.qtyOnHand}
                    aria-label={`Quantity for ${channelLabel(listing.channel)}`}
                    onBlur={(e) => handleUpdateQty(listing, Number(e.target.value))}
                    disabled={isPending}
                  />
                </Td>
                <Td num>{listing.reorderThreshold}</Td>
                <Td num>{listing.totalSales}</Td>
                <Td>
                  <Badge tone={listing.status === "active" ? "success" : "neutral"}>
                    {listing.status === "active" ? "Active" : "Inactive"}
                  </Badge>
                </Td>
                <Td>
                  <div className="flex justify-end">
                    <Button variant="ghost" size="sm" onClick={() => setToRemove(listing)} disabled={isPending}>
                      Remove
                    </Button>
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {availableChannels.length > 0 ? (
        <form
          onSubmit={handleAdd}
          noValidate
          className="flex flex-wrap items-start gap-3 bg-surface-sunken"
          style={{ padding: 16, borderTop: "1px solid var(--border)" }}
        >
          <Field label="Channel" htmlFor="listing-channel" className="flex-[1_1_180px]">
            <Select id="listing-channel" value={channel} onChange={(e) => setChannel(e.target.value)} disabled={isPending}>
              {availableChannels.map((c) => (
                <option key={c} value={c}>
                  {channelLabel(c)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Price" htmlFor="listing-price" className="flex-[0_1_150px]" error={priceError ?? undefined}>
            <Input
              id="listing-price"
              invalid={Boolean(priceError)}
              aria-describedby={priceError ? "listing-price-error" : undefined}
              mono
              inputMode="decimal"
              placeholder="14.50"
              value={salePrice}
              onChange={(e) => setSalePrice(e.target.value)}
              disabled={isPending}
            />
          </Field>
          <Field label="Reorder at" htmlFor="listing-reorder" className="flex-[0_1_150px]" error={reorderError ?? undefined}>
            <Input
              id="listing-reorder"
              invalid={Boolean(reorderError)}
              aria-describedby={reorderError ? "listing-reorder-error" : undefined}
              mono
              inputMode="numeric"
              placeholder="0"
              value={reorderThreshold}
              onChange={(e) => setReorderThreshold(e.target.value)}
              disabled={isPending}
            />
          </Field>
          <Button type="submit" variant="secondary" disabled={isPending} className="mt-5">
            Add listing
          </Button>
        </form>
      ) : null}

      <ConfirmDialog
        open={toRemove !== null}
        destructive
        title={`Remove the ${channelLabel(toRemove?.channel)} listing?`}
        body="The product stays on the marketplace itself. ShopKeep stops tracking it there."
        confirmLabel="Remove listing"
        cancelLabel="Keep listing"
        onConfirm={confirmRemove}
        onCancel={() => setToRemove(null)}
      />
    </Card>
  );
}
