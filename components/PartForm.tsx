"use client";

import { useState, useTransition } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { isMoney } from "@/lib/form-validate";

interface PartFormProps {
  onSubmit: (data: { name: string; sku: string; quantity: number; cost: string }) => Promise<void>;
  initialData?: {
    name: string;
    sku: string;
    quantity: number;
    cost: string;
  };
  isEditing?: boolean;
  /** Shows only the quantity, for a stock count update. */
  stockOnly?: boolean;
}

export default function PartForm({ onSubmit, initialData, isEditing = false, stockOnly = false }: PartFormProps) {
  const [name, setName] = useState(initialData?.name || "");
  const [sku, setSku] = useState(initialData?.sku || "");
  const [quantity, setQuantity] = useState(String(initialData?.quantity ?? 0));
  const [cost, setCost] = useState(initialData?.cost || "");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!stockOnly && (!name.trim() || !sku.trim())) {
      setError("Enter a part name and a SKU.");
      return;
    }
    if (!stockOnly && cost.trim() !== "" && !isMoney(cost)) {
      setError("Enter a cost like 0.08, or leave it blank.");
      return;
    }
    const count = Number(quantity);
    if (quantity.trim() === "" || !Number.isInteger(count) || count < 0) {
      setError("Quantity must be a whole number, zero or more.");
      return;
    }

    startTransition(async () => {
      try {
        await onSubmit({
          name: name.trim(),
          sku: sku.trim(),
          quantity: count,
          cost: cost.trim() || "0",
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn't save the part. Try again.");
      }
    });
  };

  const submitLabel = stockOnly ? "Update stock" : isEditing ? "Save part" : "Add part";

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      {error ? <Alert tone="danger">{error}</Alert> : null}

      {!stockOnly ? (
        <div className="flex flex-wrap gap-4">
          <Field label="Part name" htmlFor="name" className="flex-[2_1_280px]">
            <Input id="name" name="name" value={name} onChange={(e) => setName(e.target.value)} disabled={isPending} />
          </Field>
          <Field label="SKU" htmlFor="sku" className="flex-[1_1_160px]">
            <Input id="sku" name="sku" mono value={sku} onChange={(e) => setSku(e.target.value)} disabled={isPending} />
          </Field>
          <Field label="Cost each" htmlFor="cost" className="flex-[1_1_120px]" hint="In dollars. Leave blank for 0.">
            <Input
              id="cost"
              name="cost"
              mono
              inputMode="decimal"
              placeholder="0.00"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              disabled={isPending}
              aria-describedby="cost-hint"
            />
          </Field>
        </div>
      ) : null}

      <Field label="Quantity on hand" htmlFor="quantity" className="max-w-[200px]">
        <Input
          id="quantity"
          name="quantity"
          mono
          inputMode="numeric"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          disabled={isPending}
        />
      </Field>

      <div className="flex justify-end gap-2">
        <Button href="/dashboard/inventory" variant="secondary">
          Cancel
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? "Saving..." : submitLabel}
        </Button>
      </div>
    </form>
  );
}
