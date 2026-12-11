"use client";

export const dynamic = "force-dynamic";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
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
import { PART_STOCK_LABEL, PART_STOCK_TONE, partStockState, type PartStock } from "@/lib/part-stock";

interface Part {
  id: string;
  name: string;
  sku: string;
  qtyOnHand: number;
  reorderThreshold: number;
  location: string | null;
  cost: string;
}

type StockFilter = "all" | "low" | "out";

const STOCK_ORDER: Record<PartStock, number> = { out: 0, low: 1, ok: 2 };

const money = (amount: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(parseFloat(amount) || 0);

export default function InventoryPage() {
  const [parts, setParts] = useState<Part[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [stockFilter, setStockFilter] = useState<StockFilter>("all");
  const [toDelete, setToDelete] = useState<Part | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    const fetchParts = async () => {
      try {
        setLoading(true);
        const response = await fetch("/api/parts");
        if (!response.ok) {
          throw new Error("Failed to fetch parts");
        }
        const data = await response.json();
        setParts(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "An error occurred");
      } finally {
        setLoading(false);
      }
    };

    fetchParts();
  }, []);

  const confirmDelete = async () => {
    if (!toDelete) return;
    setIsDeleting(true);
    try {
      const response = await fetch(`/api/parts/${toDelete.id}`, { method: "DELETE" });
      if (!response.ok) {
        throw new Error("Failed to delete part");
      }
      setParts((current) => current.filter((p) => p.id !== toDelete.id));
      toast.success("Part deleted");
    } catch {
      toast.error("Couldn't delete the part. Try again.");
    } finally {
      setIsDeleting(false);
      setToDelete(null);
    }
  };

  const header = (
    <PageHeader
      title="Inventory"
      subtitle="Parts and supplies you use to make and ship products."
      action={<Button href="/dashboard/inventory/create">Add part</Button>}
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

  const needle = query.trim().toLowerCase();
  const shown = parts
    .map((part) => ({ part, stock: partStockState(part.qtyOnHand, part.reorderThreshold) }))
    .filter(
      ({ part, stock }) =>
        (!needle || part.name.toLowerCase().includes(needle) || part.sku.toLowerCase().includes(needle)) &&
        (stockFilter === "all" || stock === stockFilter)
    )
    .sort((a, b) => STOCK_ORDER[a.stock] - STOCK_ORDER[b.stock] || a.part.name.localeCompare(b.part.name));

  return (
    <div className="flex flex-col gap-6">
      {header}

      {error ? (
        <Alert tone="danger" title="Couldn't load inventory.">
          Reload the page to try again.
        </Alert>
      ) : null}

      {parts.length === 0 ? (
        <Card>
          <EmptyState title="No parts yet" action={<Button href="/dashboard/inventory/create">Add part</Button>}>
            Add the filament, hardware and packaging you use, then attach them to products.
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Search" htmlFor="part-search" className="max-w-[360px] flex-[1_1_260px]">
              <Input
                id="part-search"
                type="search"
                placeholder="Part name or SKU"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </Field>
            <Field label="Stock" htmlFor="part-stock" className="flex-[0_1_200px]">
              <Select id="part-stock" value={stockFilter} onChange={(e) => setStockFilter(e.target.value as StockFilter)}>
                <option value="all">All parts</option>
                <option value="low">Low stock</option>
                <option value="out">Out of stock</option>
              </Select>
            </Field>
          </div>

          <Card>
            {shown.length === 0 ? (
              <EmptyState
                title="No parts match"
                action={
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setQuery("");
                      setStockFilter("all");
                    }}
                  >
                    Clear filters
                  </Button>
                }
              >
                Try a different search or stock filter.
              </EmptyState>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Part</Th>
                    <Th>Location</Th>
                    <Th num>On hand</Th>
                    <Th num>Reorder at</Th>
                    <Th>Stock</Th>
                    <Th num>Cost</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {shown.map(({ part, stock }) => (
                    <tr key={part.id}>
                      <Td>
                        {part.name}
                        <Sub>{part.sku}</Sub>
                      </Td>
                      <Td>{part.location || <span className="sk-muted">—</span>}</Td>
                      <Td num>{part.qtyOnHand}</Td>
                      <Td num>{part.reorderThreshold > 0 ? part.reorderThreshold : <span className="sk-muted">—</span>}</Td>
                      <Td>
                        <Badge tone={PART_STOCK_TONE[stock]}>{PART_STOCK_LABEL[stock]}</Badge>
                      </Td>
                      <Td num>{money(part.cost)}</Td>
                      <Td>
                        <div className="flex justify-end gap-1">
                          <Button href={`/dashboard/inventory/${part.id}/edit`} variant="secondary" size="sm">
                            Update stock
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => setToDelete(part)}>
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
        </>
      )}

      <ConfirmDialog
        open={toDelete !== null}
        destructive
        busy={isDeleting}
        title={`Delete ${toDelete?.name ?? "part"}?`}
        body="It is removed from every product's parts list. This can't be undone."
        confirmLabel="Delete part"
        cancelLabel="Keep part"
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
}
