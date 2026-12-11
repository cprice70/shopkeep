"use client";

export const dynamic = "force-dynamic";

import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import PartForm from "@/components/PartForm";
import { Alert, Card, CardBody, CardHeader, PageHeader, Skeleton } from "@/components/ui";

interface Part {
  id: string;
  name: string;
  sku: string;
  qtyOnHand: number;
  cost: string;
}

const backLink = (
  <Link href="/dashboard/inventory" className="font-medium text-accent hover:text-accent-hover">
    Back to inventory
  </Link>
);

export default function EditPartStockPage() {
  const router = useRouter();
  const params = useParams();
  const partId = params.id as string;

  const [part, setPart] = useState<Part | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchPart = async () => {
      try {
        setLoading(true);
        const response = await fetch(`/api/parts/${partId}`);
        if (!response.ok) {
          throw new Error("Failed to fetch part");
        }
        const data = await response.json();
        setPart(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "An error occurred");
      } finally {
        setLoading(false);
      }
    };

    fetchPart();
  }, [partId]);

  const handleSubmit = async (data: {
    name: string;
    sku: string;
    quantity: number;
    cost: string;
  }) => {
    const response = await fetch(`/api/parts/${partId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        qtyOnHand: data.quantity,
      }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Couldn't update the stock count. Try again.");
    }

    router.push("/dashboard/inventory");
  };

  if (loading) {
    return (
      <div className="mx-auto flex max-w-[880px] flex-col gap-6" aria-busy="true">
        {backLink}
        <Card>
          <CardBody>
            <Skeleton lines={3} />
          </CardBody>
        </Card>
      </div>
    );
  }

  if (error || !part) {
    return (
      <div className="mx-auto flex max-w-[880px] flex-col gap-6">
        {backLink}
        <Alert tone="danger" title="Couldn't load this part.">
          It may have been deleted. Go back to the list or reload the page.
        </Alert>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-[880px] flex-col gap-6">
      <div className="flex flex-col gap-2">
        {backLink}
        <PageHeader title={`Update stock: ${part.name}`} subtitle={<span className="sk-mono">{part.sku}</span>} />
      </div>

      <Card>
        <CardHeader title="Stock count" />
        <CardBody>
          <PartForm
            onSubmit={handleSubmit}
            initialData={{ name: part.name, sku: part.sku, quantity: part.qtyOnHand, cost: part.cost }}
            isEditing
            stockOnly
          />
        </CardBody>
      </Card>
    </div>
  );
}
