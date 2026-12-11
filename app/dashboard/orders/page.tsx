"use client";

export const dynamic = "force-dynamic";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Alert,
  Button,
  Card,
  CardBody,
  ChannelBadge,
  Checkbox,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  StatusBadge,
  Table,
  Td,
  Th,
} from "@/components/ui";
import { channelLabel } from "@/lib/display-labels";
import { filterOrders, STATUS_FILTERS, type OrderFilter, type StatusFilter } from "@/lib/order-filter";
import { isAwaitingShipment } from "@/lib/order-status";
import { formatShipBy, noDeadlineNote } from "@/lib/ship-by";
import { fetchWaitingScope, isOursToShip, isSyncedSource, type WaitingScope } from "@/lib/waiting-orders";

interface Order {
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
  shipBy: string | null;
}

const PAGE_SIZE = 25;
const NO_FILTER: OrderFilter = { query: "", status: "all", channel: "all", dueByTomorrow: false };

/** Keeps ?due=tomorrow in step with the box, so a reload shows the same list. Other parameters are left as they are. */
function setDueInAddress(due: boolean) {
  const url = new URL(window.location.href);
  if (due) url.searchParams.set("due", "tomorrow");
  else url.searchParams.delete("due");
  window.history.replaceState(window.history.state, "", url);
}

function money(amount: string, currency: string) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(parseFloat(amount));
}

/** Blank for an order from a disconnected source: its saved status no longer says it is waiting. */
function ShipBy({ order, synced }: { order: Order; synced: boolean }) {
  if (!synced || !isAwaitingShipment(order)) return null;
  const { label, overdue } = formatShipBy(order.shipBy);
  if (overdue) return <span className="text-danger">{label}</span>;
  if (label === "No deadline") return <span className="sk-muted">{label}</span>;
  return <>{label}</>;
}

export default function OrdersPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<OrderFilter>(NO_FILTER);
  const [page, setPage] = useState(1);
  // Refines the due filter, its note and the badges of disconnected sources, so the page does not wait for it and keeps no scope if it fails.
  const [scope, setScope] = useState<WaitingScope | null>(null);

  useEffect(() => {
    fetchWaitingScope().then(setScope).catch(() => setScope(null));
  }, []);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("due") === "tomorrow") {
      setFilter((current) => ({ ...current, dueByTomorrow: true }));
    }

    const fetchOrders = async () => {
      try {
        setLoading(true);
        const response = await fetch("/api/orders");
        if (!response.ok) {
          throw new Error("Failed to fetch orders");
        }
        const data = await response.json();
        setOrders(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "An error occurred");
      } finally {
        setLoading(false);
      }
    };

    fetchOrders();
  }, []);

  // Any filter change goes back to the first page, so the result is never an empty later page.
  function changeFilter(change: Partial<OrderFilter>) {
    setFilter((current) => ({ ...current, ...change }));
    setPage(1);
    if (change.dueByTomorrow !== undefined) setDueInAddress(change.dueByTomorrow);
  }

  const header = <PageHeader title="Orders" subtitle="Every order from your connected stores." />;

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

  if (error) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Alert tone="danger" title="Couldn't load orders.">
          Reload the page to try again.
        </Alert>
      </div>
    );
  }

  const channels = [...new Set(orders.map((order) => order.channel))].sort((a, b) =>
    channelLabel(a).localeCompare(channelLabel(b))
  );
  const matching = filterOrders(orders, filter, scope);
  // Counted before the due filter, so it names the waiting orders the narrowed list cannot show.
  const note = filter.dueByTomorrow
    ? noDeadlineNote(
        filterOrders(orders, { ...filter, status: "all", dueByTomorrow: false }, scope).filter((order) =>
          isOursToShip(order, scope)
        )
      )
    : null;
  const pageCount = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const first = (current - 1) * PAGE_SIZE;
  const shown = matching.slice(first, first + PAGE_SIZE);

  return (
    <div className="flex flex-col gap-6">
      {header}

      {orders.length === 0 ? (
        <Card>
          <EmptyState title="No orders yet">Orders appear here once a store is connected.</EmptyState>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Search" htmlFor="order-search" className="max-w-[360px] flex-[1_1_260px]">
              <Input
                id="order-search"
                type="search"
                placeholder="Order number"
                value={filter.query}
                onChange={(event) => changeFilter({ query: event.target.value })}
              />
            </Field>
            <Field label="Status" htmlFor="order-status" className="flex-[0_1_200px]">
              <Select
                id="order-status"
                value={filter.status}
                onChange={(event) => changeFilter({ status: event.target.value as StatusFilter })}
              >
                <option value="all">All statuses</option>
                {STATUS_FILTERS.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Channel" htmlFor="order-channel" className="flex-[0_1_200px]">
              <Select
                id="order-channel"
                value={filter.channel}
                onChange={(event) => changeFilter({ channel: event.target.value })}
              >
                <option value="all">All channels</option>
                {channels.map((channel) => (
                  <option key={channel} value={channel}>
                    {channelLabel(channel)}
                  </option>
                ))}
              </Select>
            </Field>
            <Checkbox
              label="Due by tomorrow"
              checked={filter.dueByTomorrow}
              onChange={(event) => changeFilter({ dueByTomorrow: event.target.checked })}
            />
          </div>

          {note && <p className="text-xs text-ink-muted">{note}</p>}

          <Card>
            {matching.length === 0 ? (
              <EmptyState
                title="No orders match"
                action={
                  <Button variant="secondary" onClick={() => changeFilter(NO_FILTER)}>
                    Clear filters
                  </Button>
                }
              >
                {filter.dueByTomorrow
                  ? "Try a different search, status or channel, or untick Due by tomorrow."
                  : "Try a different search, status or channel."}
              </EmptyState>
            ) : (
              <>
                <Table>
                  <thead>
                    <tr>
                      <Th>Order</Th>
                      <Th>Channel</Th>
                      <Th>Status</Th>
                      <Th>Ship by</Th>
                      <Th num>Total</Th>
                      <Th>Date</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((order) => {
                      const synced = isSyncedSource(order, scope);
                      return (
                      <tr key={order.id}>
                        <Td>
                          <Link className="sk-mono" href={`/dashboard/orders/${order.id}`}>
                            {order.orderNumber}
                          </Link>
                        </Td>
                        <Td>
                          <ChannelBadge channel={order.channel} />
                        </Td>
                        <Td>
                          <StatusBadge order={order} synced={synced} />
                        </Td>
                        <Td>
                          <ShipBy order={order} synced={synced} />
                        </Td>
                        <Td num>{money(order.totalPrice, order.currency)}</Td>
                        <Td>{new Date(order.orderedAt).toLocaleDateString()}</Td>
                      </tr>
                      );
                    })}
                  </tbody>
                </Table>
                <div
                  className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted"
                  style={{ padding: "12px 16px", borderTop: "1px solid var(--border)" }}
                >
                  <span>
                    Showing {first + 1} to {first + shown.length} of {matching.length}
                  </span>
                  <div className="flex gap-2">
                    <Button variant="secondary" size="sm" disabled={current <= 1} onClick={() => setPage(current - 1)}>
                      Previous
                    </Button>
                    <Button variant="secondary" size="sm" disabled={current >= pageCount} onClick={() => setPage(current + 1)}>
                      Next
                    </Button>
                  </div>
                </div>
              </>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
