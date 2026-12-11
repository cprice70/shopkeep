"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Select,
  Sub,
  Table,
  Td,
  Th,
} from "@/components/ui";
import { PART_STOCK_LABEL, PART_STOCK_TONE, partStockState } from "@/lib/part-stock";

export interface ProductPartEntry {
  id: string;
  partId: string;
  qtyRequired: number;
  part: {
    id: string;
    name: string;
    sku: string;
    qtyOnHand: number;
    reorderThreshold?: number | null;
  };
}

interface AvailablePart {
  id: string;
  name: string;
  sku: string;
}

interface PartsListProps {
  productId: string;
  productParts: ProductPartEntry[];
  onChange: () => void;
}

const WHOLE_NUMBER_MESSAGE = "Quantity per product must be a whole number above zero.";

export default function PartsList({ productId, productParts, onChange }: PartsListProps) {
  const [allParts, setAllParts] = useState<AvailablePart[] | null>(null);
  const [chosenPartId, setSelectedPartId] = useState("");
  const [qtyRequired, setQtyRequired] = useState("1");
  const [error, setError] = useState<string | null>(null);
  const [toRemove, setToRemove] = useState<ProductPartEntry | null>(null);
  const [isPending, startTransition] = useTransition();

  const availableParts = (allParts ?? []).filter((p) => !productParts.some((pp) => pp.partId === p.id));
  // The chosen part can join the list after an add; fall back to the first one still free.
  const selectedPartId = availableParts.some((p) => p.id === chosenPartId) ? chosenPartId : availableParts[0]?.id ?? "";

  useEffect(() => {
    const loadParts = async () => {
      const response = await fetch("/api/parts");
      if (!response.ok) {
        setError("Couldn't load your parts. Reload the page to try again.");
        return;
      }
      setAllParts(await response.json());
    };
    loadParts();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedPartId) {
      setError("Choose a part to add.");
      return;
    }
    const qty = Number(qtyRequired);
    if (!Number.isInteger(qty) || qty <= 0) {
      setError(WHOLE_NUMBER_MESSAGE);
      return;
    }

    startTransition(async () => {
      const response = await fetch(`/api/products/${productId}/parts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ partId: selectedPartId, qtyRequired: qty }),
      });

      if (!response.ok) {
        const body = await response.json();
        setError(body.error || "Couldn't add the part. Try again.");
        return;
      }

      setQtyRequired("1");
      onChange();
    });
  };

  const handleUpdateQty = async (entry: ProductPartEntry, qty: number) => {
    if (qty === entry.qtyRequired) return;
    if (!Number.isInteger(qty) || qty <= 0) {
      setError(WHOLE_NUMBER_MESSAGE);
      return;
    }
    setError(null);
    startTransition(async () => {
      const response = await fetch(`/api/products/${productId}/parts?partId=${entry.partId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ qtyRequired: qty }),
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
    const entry = toRemove;
    setError(null);
    try {
      const response = await fetch(`/api/products/${productId}/parts?partId=${entry.partId}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Remove failed");
      toast.success(`${entry.part.name} removed from this product`);
      onChange();
    } catch {
      toast.error("Couldn't remove the part. Try again.");
    } finally {
      setToRemove(null);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Parts list"
        action={
          <span className="sk-muted" style={{ fontSize: 12 }}>
            Parts used to make one
          </span>
        }
      />

      {error ? (
        <div style={{ padding: "16px 16px 0" }}>
          <Alert tone="danger">{error}</Alert>
        </div>
      ) : null}

      {productParts.length === 0 ? (
        <EmptyState title="No parts yet">Add the parts and supplies it takes to make one of this product.</EmptyState>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Part</Th>
              <Th num>Qty per product</Th>
              <Th num>On hand</Th>
              <Th>Stock</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {productParts.map((pp) => {
              const stock = partStockState(pp.part.qtyOnHand, pp.part.reorderThreshold);
              return (
                <tr key={pp.id}>
                  <Td>
                    <Link href={`/dashboard/inventory/${pp.part.id}/edit`}>{pp.part.name}</Link>
                    <Sub>{pp.part.sku}</Sub>
                  </Td>
                  <Td num>
                    <Input
                      qty
                      key={`${pp.id}-${pp.qtyRequired}`}
                      defaultValue={pp.qtyRequired}
                      aria-label={`Quantity of ${pp.part.name}`}
                      onBlur={(e) => handleUpdateQty(pp, Number(e.target.value))}
                      disabled={isPending}
                    />
                  </Td>
                  <Td num>{pp.part.qtyOnHand}</Td>
                  <Td>
                    <Badge tone={PART_STOCK_TONE[stock]}>{PART_STOCK_LABEL[stock]}</Badge>
                  </Td>
                  <Td>
                    <div className="flex justify-end">
                      <Button variant="ghost" size="sm" onClick={() => setToRemove(pp)} disabled={isPending}>
                        Remove
                      </Button>
                    </div>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}

      {allParts !== null && allParts.length === 0 ? (
        <div className="bg-surface-sunken" style={{ padding: 16, borderTop: "1px solid var(--border)" }}>
          <Button href="/dashboard/inventory/create" variant="secondary">
            Add a part in Inventory first
          </Button>
        </div>
      ) : availableParts.length > 0 ? (
        <form
          onSubmit={handleAdd}
          noValidate
          className="flex flex-wrap items-end gap-3 bg-surface-sunken"
          style={{ padding: 16, borderTop: "1px solid var(--border)" }}
        >
          <Field label="Part" htmlFor="bom-part" className="flex-[1_1_240px]">
            <Select id="bom-part" value={selectedPartId} onChange={(e) => setSelectedPartId(e.target.value)} disabled={isPending}>
              {availableParts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Qty per product" htmlFor="bom-qty" className="flex-[0_1_140px]">
            <Input
              id="bom-qty"
              mono
              inputMode="numeric"
              value={qtyRequired}
              onChange={(e) => setQtyRequired(e.target.value)}
              disabled={isPending}
            />
          </Field>
          <Button type="submit" variant="secondary" disabled={isPending}>
            Add part
          </Button>
        </form>
      ) : null}

      <ConfirmDialog
        open={toRemove !== null}
        destructive
        title={`Remove ${toRemove?.part.name ?? "this part"} from this product?`}
        body="The part itself stays in Inventory."
        confirmLabel="Remove part"
        cancelLabel="Keep part"
        onConfirm={confirmRemove}
        onCancel={() => setToRemove(null)}
      />
    </Card>
  );
}
