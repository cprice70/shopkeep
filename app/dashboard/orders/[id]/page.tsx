"use client";

export const dynamic = "force-dynamic";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  ChannelBadge,
  PageHeader,
  Skeleton,
  StatusBadge,
  Table,
  Td,
  Th,
} from "@/components/ui";
import { fetchConnectedSources, isSyncedSource } from "@/lib/waiting-orders";

interface OrderLineItem {
  id: string;
  sku: string;
  quantity: number;
  price: string;
  title: string;
  productId: string | null;
  product: { id: string; name: string } | null;
}

interface OrderDetail {
  id: string;
  source: string;
  channel: string;
  orderNumber: string;
  financialStatus: string | null;
  fulfillmentStatus: string | null;
  totalPrice: string;
  currency: string;
  orderedAt: string;
  cancelledAt: string | null;
  lineItems: OrderLineItem[];
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-ink-muted">{label}</div>
      <div className="mt-1">{children}</div>
    </div>
  );
}

const backLink = (
  <Link href="/dashboard/orders" className="font-medium text-accent hover:text-accent-hover">
    Back to orders
  </Link>
);

export default function OrderDetailPage() {
  const params = useParams();
  const orderId = params.id as string;

  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Refines only the badge of an order from a disconnected source, so the page does not wait for it and keeps none if it fails.
  const [sources, setSources] = useState<Set<string> | null>(null);

  useEffect(() => {
    fetchConnectedSources().then(setSources).catch(() => setSources(null));
  }, []);

  useEffect(() => {
    const fetchOrder = async () => {
      try {
        setLoading(true);
        const response = await fetch(`/api/orders/${orderId}`);
        if (!response.ok) {
          throw new Error("Failed to fetch order");
        }
        const data = await response.json();
        setOrder(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "An error occurred");
      } finally {
        setLoading(false);
      }
    };

    fetchOrder();
  }, [orderId]);

  if (loading) {
    return (
      <div className="mx-auto flex max-w-[880px] flex-col gap-6" aria-busy="true">
        {backLink}
        <Card>
          <CardBody>
            <Skeleton lines={5} />
          </CardBody>
        </Card>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="mx-auto flex max-w-[880px] flex-col gap-6">
        {backLink}
        <Alert tone="danger" title="Couldn't load this order.">
          It may have been removed. Go back to the list or reload the page.
        </Alert>
      </div>
    );
  }

  const money = (amount: string) =>
    new Intl.NumberFormat("en-US", { style: "currency", currency: order.currency }).format(parseFloat(amount));

  return (
    <div className="mx-auto flex max-w-[880px] flex-col gap-6">
      <div className="flex flex-col gap-2">
        {backLink}
        <PageHeader
          title={
            <>
              Order <span className="sk-mono">{order.orderNumber}</span>
            </>
          }
          action={
            <div className="flex flex-wrap items-center gap-2">
              <ChannelBadge channel={order.channel} />
              <StatusBadge order={order} synced={isSyncedSource(order, sources && { sources })} />
            </div>
          }
        />
      </div>

      <Card>
        <CardHeader title="Details" />
        <CardBody className="flex flex-wrap gap-x-8 gap-y-3">
          <Fact label="Total">
            <span className="sk-mono">{money(order.totalPrice)}</span>
          </Fact>
          <Fact label="Ordered">{new Date(order.orderedAt).toLocaleString()}</Fact>
          {order.cancelledAt ? <Fact label="Cancelled">{new Date(order.cancelledAt).toLocaleString()}</Fact> : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Line items" />
        <Table>
          <thead>
            <tr>
              <Th>Title</Th>
              <Th>SKU</Th>
              <Th num>Qty</Th>
              <Th num>Price</Th>
            </tr>
          </thead>
          <tbody>
            {order.lineItems.map((item) => (
              <tr key={item.id}>
                <Td>
                  {item.product ? <Link href={`/dashboard/products/${item.product.id}`}>{item.title}</Link> : item.title}
                </Td>
                <Td className="sk-mono">{item.sku}</Td>
                <Td num>{item.quantity}</Td>
                <Td num>{money(item.price)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}
