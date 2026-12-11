"use client";

export const dynamic = "force-dynamic";

import Link from "next/link";
import { useRouter } from "next/navigation";
import ProductForm from "@/components/ProductForm";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui";

export default function CreateProductPage() {
  const router = useRouter();

  const handleSubmit = async (data: { name: string; sku: string; description: string; category: string }) => {
    const response = await fetch("/api/products", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Couldn't add the product. Try again.");
    }

    router.push("/dashboard/products");
  };

  return (
    <div className="mx-auto flex max-w-[880px] flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href="/dashboard/products" className="font-medium text-accent hover:text-accent-hover">
          Back to products
        </Link>
        <PageHeader title="Add product" subtitle="Listings and parts can be added once the product is saved." />
      </div>

      <Card>
        <CardHeader title="Details" />
        <CardBody>
          <ProductForm onSubmit={handleSubmit} />
        </CardBody>
      </Card>
    </div>
  );
}
