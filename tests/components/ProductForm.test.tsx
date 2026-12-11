import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ProductForm from "@/components/ProductForm";

afterEach(() => cleanup());

describe("ProductForm", () => {
  it("labels its fields and names the action for a new product", () => {
    render(<ProductForm onSubmit={vi.fn()} />);
    expect(screen.getByLabelText("Product name").className).toContain("sk-input");
    expect(screen.getByLabelText("SKU")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add product" })).toBeTruthy();
  });
  it("says what is missing instead of submitting", () => {
    const onSubmit = vi.fn();
    render(<ProductForm onSubmit={onSubmit} />);
    fireEvent.click(screen.getByRole("button", { name: "Add product" }));
    expect(screen.getByRole("alert").textContent).toContain("Enter a product name and a SKU.");
    expect(onSubmit).not.toHaveBeenCalled();
  });
  it("locks the SKU when editing and submits trimmed values", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<ProductForm onSubmit={onSubmit} isEditing initialData={{ name: " Cedar ", sku: "CDR", description: "", category: "Keychains" }} />);
    expect((screen.getByLabelText("SKU") as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Save product" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ name: "Cedar", sku: "CDR", description: "", category: "Keychains" }));
  });
  it("shows the server's message when saving fails", async () => {
    render(<ProductForm onSubmit={vi.fn().mockRejectedValue(new Error("SKU already exists"))} initialData={{ name: "A", sku: "B" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Add product" }));
    expect((await screen.findByRole("alert")).textContent).toContain("SKU already exists");
  });
});
