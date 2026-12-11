import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Checkbox, Field, Input, Segmented, Select } from "@/components/ui";

afterEach(() => cleanup());

describe("form components", () => {
  it("Field ties the label to its control and shows the hint", () => {
    render(<Field label="SKU" htmlFor="sku" hint="Must match the SKU on your listings."><Input id="sku" /></Field>);
    expect(screen.getByLabelText("SKU").id).toBe("sku");
    expect(screen.getByText("Must match the SKU on your listings.")).toBeTruthy();
  });
  it("Field shows the error instead of the hint", () => {
    render(<Field label="SKU" htmlFor="sku" hint="hint text" error="Enter a SKU."><Input id="sku" invalid /></Field>);
    expect(screen.getByText("Enter a SKU.").className).toContain("sk-error");
    expect(screen.queryByText("hint text")).toBeNull();
    expect(screen.getByLabelText("SKU").getAttribute("aria-invalid")).toBe("true");
  });
  it("Input qty is a right-aligned numeric field", () => {
    render(<Input qty aria-label="Reorder point" defaultValue="5" />);
    const input = screen.getByLabelText("Reorder point");
    expect(input.className).toContain("sk-input--qty");
    expect(input.getAttribute("inputmode")).toBe("numeric");
  });
  it("Select and Checkbox are reachable by label", () => {
    render(<><Field label="Role" htmlFor="role"><Select id="role"><option>Member</option></Select></Field>
      <Checkbox label="Select all products" /></>);
    expect(screen.getByLabelText("Role").tagName).toBe("SELECT");
    expect((screen.getByLabelText("Select all products") as HTMLInputElement).type).toBe("checkbox");
  });
  it("Segmented marks the current option and reports a change", () => {
    const onChange = vi.fn();
    render(<Segmented label="Time window" value={7} onChange={onChange}
      options={[{ value: 7, label: "7 days" }, { value: 30, label: "30 days" }]} />);
    expect(screen.getByRole("group", { name: "Time window" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "7 days" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "30 days" }));
    expect(onChange).toHaveBeenCalledWith(30);
  });
});
