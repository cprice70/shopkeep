import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Alert, Badge, Button, ChannelBadge, PageHeader, StatusBadge, Table, Td, Th, Tr } from "@/components/ui";

afterEach(() => cleanup());
const waiting = { cancelledAt: null, fulfillmentStatus: null, financialStatus: "paid" };

describe("display components", () => {
  it("Button defaults to a primary button of type button", () => {
    render(<Button>Save product</Button>);
    const button = screen.getByRole("button", { name: "Save product" });
    expect(button.getAttribute("type")).toBe("button");
    expect(button.className).toContain("sk-btn--primary");
  });
  it("Button with href renders a link with button styling", () => {
    render(<Button href="/dashboard/products/create" variant="secondary" size="sm">Add product</Button>);
    const link = screen.getByRole("link", { name: "Add product" });
    expect(link.getAttribute("href")).toBe("/dashboard/products/create");
    expect(link.className).toContain("sk-btn--secondary");
    expect(link.className).toContain("sk-btn--sm");
  });
  it("Badge print tone uses the solid danger style", () => {
    render(<Badge tone="print">Print 3</Badge>);
    expect(screen.getByText("Print 3").className).toContain("sk-badge--print");
  });
  it("StatusBadge shows the mapped label, and Blocked with an icon when blocked", () => {
    const { rerender } = render(<StatusBadge order={waiting} />);
    expect(screen.getByText("Waiting to ship").className).toContain("sk-badge--warning");
    rerender(<StatusBadge order={waiting} blocked />);
    const blocked = screen.getByText("Blocked");
    expect(blocked.className).toContain("sk-badge--danger");
    expect(blocked.querySelector("svg")).toBeTruthy();
  });
  it("ChannelBadge never shows a raw channel value", () => {
    render(<ChannelBadge channel="in_person" />);
    expect(screen.getByText("In person")).toBeTruthy();
    expect(screen.queryByText(/in_person/i)).toBeNull();
  });
  it("Alert danger is announced and carries an icon", () => {
    render(<Alert tone="danger" title="2 items short.">Print 5 to fill open orders.</Alert>);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("2 items short.");
    expect(alert.querySelector("svg")).toBeTruthy();
  });
  it("Alert of other tones uses role status", () => {
    render(<Alert tone="info">Only owners can see this page.</Alert>);
    expect(screen.getByRole("status")).toBeTruthy();
  });
  it("PageHeader renders the page h1", () => {
    render(<PageHeader title="Orders" subtitle="Every order" />);
    expect(screen.getByRole("heading", { level: 1, name: "Orders" })).toBeTruthy();
  });
  it("Table marks numeric cells and short rows", () => {
    render(<Table><thead><tr><Th>Product</Th><Th num>Need</Th></tr></thead>
      <tbody><Tr short><Td>Cedar</Td><Td num>4</Td></Tr></tbody></Table>);
    expect(screen.getByRole("columnheader", { name: "Need" }).className).toContain("num");
    expect(screen.getByText("4").className).toContain("num");
    expect(screen.getByText("Cedar").closest("tr")?.className).toContain("is-short");
  });
});
