"use client";

export const dynamic = "force-dynamic";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useParams } from "next/navigation";
import toast from "react-hot-toast";
import ChannelListings from "@/components/ChannelListings";
import PartsList, { ProductPartEntry } from "@/components/PartsList";
import ProductForm from "@/components/ProductForm";
import { Alert, Button, Card, CardBody, CardHeader, ConfirmDialog, PageHeader, Skeleton } from "@/components/ui";

interface Product {
  id: string;
  name: string;
  sku: string;
  description: string | null;
  category: string | null;
  productChannels: {
    id: string;
    channel: string;
    salePrice: string;
    qtyOnHand: number;
    reorderThreshold: number;
    totalSales: number;
    status: string;
  }[];
  productParts: ProductPartEntry[];
}

const backLink = (
  <Link href="/dashboard/products" className="font-medium text-accent hover:text-accent-hover">
    Back to products
  </Link>
);

export default function ProductDetailPage() {
  const router = useRouter();
  const params = useParams();
  const productId = params.id as string;

  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // `quiet` refreshes after a listing or part change without swapping the page for a skeleton.
  const fetchProduct = useCallback(
    async (quiet = false) => {
      try {
        if (!quiet) setLoading(true);
        const response = await fetch(`/api/products/${productId}`);
        if (!response.ok) {
          throw new Error("Failed to fetch product");
        }
        setProduct(await response.json());
      } catch (err) {
        setError(err instanceof Error ? err.message : "An error occurred");
      } finally {
        setLoading(false);
      }
    },
    [productId]
  );

  useEffect(() => {
    fetchProduct();
  }, [fetchProduct]);

  const handleSubmit = async (data: { name: string; sku: string; description: string; category: string }) => {
    const response = await fetch(`/api/products/${productId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: data.name,
        description: data.description,
        category: data.category,
      }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Couldn't save the product. Try again.");
    }

    router.push("/dashboard/products");
  };

  const confirmDelete = async () => {
    setIsDeleting(true);
    try {
      const response = await fetch(`/api/products/${productId}`, { method: "DELETE" });
      if (!response.ok) {
        throw new Error("Failed to delete product");
      }
      toast.success("Product deleted");
      router.push("/dashboard/products");
    } catch {
      toast.error("Couldn't delete the product. Try again.");
      setIsDeleting(false);
      setConfirmingDelete(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto flex max-w-[880px] flex-col gap-6" aria-busy="true">
        {backLink}
        <Card>
          <CardBody>
            <Skeleton lines={6} />
          </CardBody>
        </Card>
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="mx-auto flex max-w-[880px] flex-col gap-6">
        {backLink}
        <Alert tone="danger" title="Couldn't load this product.">
          It may have been deleted. Go back to the list or reload the page.
        </Alert>
      </div>
    );
  }

  const refresh = () => fetchProduct(true);

  return (
    <div className="mx-auto flex max-w-[880px] flex-col gap-6">
      <div className="flex flex-col gap-2">
        {backLink}
        <PageHeader
          title={product.name}
          subtitle={<span className="sk-mono">{product.sku}</span>}
          action={
            <Button variant="ghost" onClick={() => setConfirmingDelete(true)}>
              Delete product
            </Button>
          }
        />
      </div>

      <Card>
        <CardHeader title="Details" />
        <CardBody>
          <ProductForm onSubmit={handleSubmit} initialData={product} isEditing />
        </CardBody>
      </Card>

      <ChannelListings productId={productId} channels={product.productChannels} onChange={refresh} />

      <PartsList productId={productId} productParts={product.productParts} onChange={refresh} />

      <ConfirmDialog
        open={confirmingDelete}
        destructive
        busy={isDeleting}
        title={`Delete ${product.name}?`}
        body="Its channel listings and its parts list are deleted too. Orders already placed are kept. This can't be undone."
        confirmLabel="Delete product"
        cancelLabel="Keep product"
        onConfirm={confirmDelete}
        onCancel={() => setConfirmingDelete(false)}
      />
    </div>
  );
}
