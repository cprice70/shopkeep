"use client";

import { useState, useTransition } from "react";
import DOMPurify from "dompurify";
import { Alert, Button, Field, Input, Textarea } from "@/components/ui";

interface ProductFormProps {
  onSubmit: (data: { name: string; sku: string; description: string; category: string }) => Promise<void>;
  initialData?: {
    name: string;
    sku: string;
    description?: string | null;
    category?: string | null;
  };
  isEditing?: boolean;
}

export default function ProductForm({ onSubmit, initialData, isEditing = false }: ProductFormProps) {
  const [name, setName] = useState(initialData?.name || "");
  const [sku, setSku] = useState(initialData?.sku || "");
  const [description, setDescription] = useState(initialData?.description || "");
  const [category, setCategory] = useState(initialData?.category || "");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim() || !sku.trim()) {
      setError("Enter a product name and a SKU.");
      return;
    }

    startTransition(async () => {
      try {
        await onSubmit({
          name: name.trim(),
          sku: sku.trim(),
          description: description.trim(),
          category: category.trim(),
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn't save the product. Try again.");
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <div className="flex flex-wrap gap-4">
        <Field label="Product name" htmlFor="name" className="flex-[2_1_280px]">
          <Input id="name" name="name" value={name} onChange={(e) => setName(e.target.value)} disabled={isPending} />
        </Field>
        <Field
          label="SKU"
          htmlFor="sku"
          className="flex-[1_1_160px]"
          hint={isEditing ? "The SKU can't be changed once the product exists." : "Must match the SKU on your listings."}
        >
          <Input
            id="sku"
            name="sku"
            mono
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            disabled={isPending || isEditing}
            aria-describedby="sku-hint"
          />
        </Field>
        <Field label="Category" htmlFor="category" className="flex-[1_1_160px]">
          <Input
            id="category"
            name="category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            disabled={isPending}
          />
        </Field>
      </div>

      <Field label="Description" htmlFor="description" hint="Basic HTML is allowed. A preview appears below as you type.">
        <Textarea
          id="description"
          name="description"
          rows={4}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={isPending}
          aria-describedby="description-hint"
        />
      </Field>
      {description.trim() ? (
        <div>
          <div className="sk-label">Preview</div>
          <div
            className="mt-1 rounded-md border border-border bg-surface-sunken p-3"
            dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(description) }}
          />
        </div>
      ) : null}

      <div className="flex justify-end gap-2">
        <Button href="/dashboard/products" variant="secondary">
          Cancel
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? "Saving..." : isEditing ? "Save product" : "Add product"}
        </Button>
      </div>
    </form>
  );
}
