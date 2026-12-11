import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import PartForm from "@/components/PartForm";

afterEach(() => cleanup());

describe("PartForm", () => {
  it("asks for a name and SKU on a new part", () => {
    const onSubmit = vi.fn();
    render(<PartForm onSubmit={onSubmit} />);
    fireEvent.click(screen.getByRole("button", { name: "Add part" }));
    expect(screen.getByRole("alert").textContent).toContain("Enter a part name and a SKU.");
    expect(onSubmit).not.toHaveBeenCalled();
  });
  it("submits a new part with a numeric quantity and a default cost", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<PartForm onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText("Part name"), { target: { value: " Keyring " } });
    fireEvent.change(screen.getByLabelText("SKU"), { target: { value: "KR-25" } });
    fireEvent.change(screen.getByLabelText("Quantity on hand"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Add part" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ name: "Keyring", sku: "KR-25", quantity: 12, cost: "0" }));
  });
  it("shows only the quantity when updating stock, starting from the current count", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<PartForm onSubmit={onSubmit} isEditing stockOnly initialData={{ name: "Keyring", sku: "KR-25", quantity: 7, cost: "0.08" }} />);
    expect(screen.queryByLabelText("Part name")).toBeNull();
    expect((screen.getByLabelText("Quantity on hand") as HTMLInputElement).value).toBe("7");
    fireEvent.change(screen.getByLabelText("Quantity on hand"), { target: { value: "9" } });
    fireEvent.click(screen.getByRole("button", { name: "Update stock" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ quantity: 9 })));
  });
  it("rejects a negative or non-numeric quantity", () => {
    const onSubmit = vi.fn();
    render(<PartForm onSubmit={onSubmit} isEditing stockOnly initialData={{ name: "K", sku: "K", quantity: 1, cost: "0" }} />);
    fireEvent.change(screen.getByLabelText("Quantity on hand"), { target: { value: "-2" } });
    fireEvent.click(screen.getByRole("button", { name: "Update stock" }));
    expect(screen.getByRole("alert").textContent).toContain("Quantity must be a whole number, zero or more.");
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("PartForm cost", () => {
  it("rejects a cost that is not a plain amount", () => {
    const onSubmit = vi.fn();
    render(<PartForm onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText("Part name"), { target: { value: "Keyring" } });
    fireEvent.change(screen.getByLabelText("SKU"), { target: { value: "KR-25" } });
    fireEvent.change(screen.getByLabelText("Cost each"), { target: { value: "$0.08" } });
    fireEvent.click(screen.getByRole("button", { name: "Add part" }));
    expect(screen.getByRole("alert").textContent).toContain("Enter a cost like 0.08, or leave it blank.");
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
