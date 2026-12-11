"use client";

export const dynamic = "force-dynamic";

import { useEffect, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import {
  Alert,
  Button,
  Card,
  CardBody,
  ChannelBadge,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Sub,
  Table,
  Td,
  Th,
} from "@/components/ui";
import { channelLabel } from "@/lib/display-labels";
import { isMoney } from "@/lib/form-validate";

interface Product {
  id: string;
  name: string;
  sku: string;
  createdAt: string;
  productChannels: { id: string; channel: string }[];
}

const BULK_CHANNEL_OPTIONS = ["amazon", "etsy", "walmart", "tiktok", "in_person"];

export default function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkChannel, setBulkChannel] = useState("amazon");
  const [bulkPrice, setBulkPrice] = useState("");
  const [bulkPriceError, setBulkPriceError] = useState<string | null>(null);
  const [isBulkSubmitting, setIsBulkSubmitting] = useState(false);
  const [toDelete, setToDelete] = useState<Product | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedIds((prev) => (prev.size === products.length ? new Set() : new Set(products.map((p) => p.id))));
  };

  useEffect(() => {
    const fetchProducts = async () => {
      try {
        setLoading(true);
        const response = await fetch("/api/products");
        if (!response.ok) {
          throw new Error("Failed to fetch products");
        }
        const data = await response.json();
        setProducts(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "An error occurred");
      } finally {
        setLoading(false);
      }
    };

    fetchProducts();
  }, []);

  const confirmDelete = async () => {
    if (!toDelete) return;
    setIsDeleting(true);
    try {
      const response = await fetch(`/api/products/${toDelete.id}`, { method: "DELETE" });
      if (!response.ok) {
        throw new Error("Failed to delete product");
      }
      setProducts((current) => current.filter((p) => p.id !== toDelete.id));
      setSelectedIds((current) => {
        const next = new Set(current);
        next.delete(toDelete.id);
        return next;
      });
      toast.success("Product deleted");
    } catch {
      toast.error("Couldn't delete the product. Try again.");
    } finally {
      setIsDeleting(false);
      setToDelete(null);
    }
  };

  const handleBulkAdd = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!isMoney(bulkPrice)) {
      setBulkPriceError("Enter a price like 14.50.");
      return;
    }
    setBulkPriceError(null);
    setIsBulkSubmitting(true);

    try {
      const response = await fetch("/api/products/channels/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productIds: Array.from(selectedIds),
          channel: bulkChannel,
          salePrice: bulkPrice.trim(),
        }),
      });

      if (!response.ok) {
        const body = await response.json();
        throw new Error(body.error || "Couldn't add the marketplace to the selected products.");
      }

      const { added, skipped } = await response.json();
      toast.success(
        `Added ${channelLabel(bulkChannel)} to ${added} ${added === 1 ? "product" : "products"} (${skipped} already listed)`
      );
      setSelectedIds(new Set());
      setBulkPrice("");

      const refreshed = await fetch("/api/products");
      if (refreshed.ok) {
        setProducts(await refreshed.json());
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't add the marketplace to the selected products.");
    } finally {
      setIsBulkSubmitting(false);
    }
  };

  const header = (
    <PageHeader
      title="Products"
      subtitle="What you sell, and where each product is listed."
      action={<Button href="/dashboard/products/create">Add product</Button>}
    />
  );

  if (loading) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        {header}
        <Card>
          <CardBody>
            <Skeleton lines={8} />
          </CardBody>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {header}

      {error ? (
        <Alert tone="danger" title="Couldn't load products.">
          Reload the page to try again.
        </Alert>
      ) : null}

      {selectedIds.size > 0 ? (
        <Card>
          <form onSubmit={handleBulkAdd} className="sk-card__body flex flex-wrap items-end gap-3" noValidate>
            <div className="mr-auto self-center font-medium">
              {selectedIds.size} {selectedIds.size === 1 ? "product" : "products"} selected
            </div>
            <Field label="Marketplace" htmlFor="bulk-channel" className="flex-[0_1_180px]">
              <Select
                id="bulk-channel"
                value={bulkChannel}
                onChange={(e) => setBulkChannel(e.target.value)}
                disabled={isBulkSubmitting}
              >
                {BULK_CHANNEL_OPTIONS.map((c) => (
                  <option key={c} value={c}>
                    {channelLabel(c)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Sale price" htmlFor="bulk-price" error={bulkPriceError ?? undefined} className="flex-[0_1_140px]">
              <Input
                id="bulk-price"
                mono
                inputMode="decimal"
                placeholder="0.00"
                value={bulkPrice}
                invalid={Boolean(bulkPriceError)}
                aria-describedby={bulkPriceError ? "bulk-price-error" : undefined}
                onChange={(e) => setBulkPrice(e.target.value)}
                disabled={isBulkSubmitting}
              />
            </Field>
            <Button type="submit" disabled={isBulkSubmitting}>
              {isBulkSubmitting ? "Adding..." : "Add to marketplace"}
            </Button>
          </form>
        </Card>
      ) : null}

      <Card>
        {products.length === 0 ? (
          <EmptyState title="No products yet" action={<Button href="/dashboard/products/create">Add product</Button>}>
            Add the first thing you sell to start tracking its listings and parts.
          </EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th style={{ width: 40 }}>
                  <input
                    type="checkbox"
                    checked={selectedIds.size === products.length}
                    onChange={toggleSelectAll}
                    aria-label="Select all products"
                    style={{ width: 16, height: 16, accentColor: "var(--accent)" }}
                  />
                </Th>
                <Th>Product</Th>
                <Th>Channels</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {products.map((product) => (
                <tr key={product.id}>
                  <Td>
                    <input
                      type="checkbox"
                      checked={selectedIds.has(product.id)}
                      onChange={() => toggleSelected(product.id)}
                      aria-label={`Select ${product.name}`}
                      style={{ width: 16, height: 16, accentColor: "var(--accent)" }}
                    />
                  </Td>
                  <Td>
                    <Link href={`/dashboard/products/${product.id}`}>{product.name}</Link>
                    <Sub>{product.sku}</Sub>
                  </Td>
                  <Td>
                    {product.productChannels.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {product.productChannels.map((listing) => (
                          <ChannelBadge key={listing.id} channel={listing.channel} />
                        ))}
                      </div>
                    ) : (
                      <span className="sk-muted">Not listed</span>
                    )}
                  </Td>
                  <Td>
                    <div className="flex justify-end gap-1">
                      <Button href={`/dashboard/products/${product.id}`} variant="secondary" size="sm">
                        Edit
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setToDelete(product)}>
                        Delete
                      </Button>
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <ConfirmDialog
        open={toDelete !== null}
        destructive
        busy={isDeleting}
        title={`Delete ${toDelete?.name ?? "product"}?`}
        body="Its channel listings and its parts list are deleted too. Orders already placed are kept. This can't be undone."
        confirmLabel="Delete product"
        cancelLabel="Keep product"
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
}
