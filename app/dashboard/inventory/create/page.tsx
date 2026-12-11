"use client";

export const dynamic = "force-dynamic";

import { useRouter } from "next/navigation";
import Link from "next/link";
import PartForm from "@/components/PartForm";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui";

export default function CreatePartPage() {
  const router = useRouter();

  const handleSubmit = async (data: {
    name: string;
    sku: string;
    quantity: number;
    cost: string;
  }) => {
    const response = await fetch("/api/parts", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: data.name,
        sku: data.sku,
        qtyOnHand: data.quantity,
        cost: data.cost,
      }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Couldn't add the part. Try again.");
    }

    router.push("/dashboard/inventory");
  };

  return (
    <div className="mx-auto flex max-w-[880px] flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href="/dashboard/inventory" className="font-medium text-accent hover:text-accent-hover">
          Back to inventory
        </Link>
        <PageHeader title="Add part" subtitle="A part is anything you use up making or shipping a product." />
      </div>

      <Card>
        <CardHeader title="Details" />
        <CardBody>
          <PartForm onSubmit={handleSubmit} />
        </CardBody>
      </Card>
    </div>
  );
}
