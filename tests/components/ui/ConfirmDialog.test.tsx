import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "@/components/ui";

afterEach(() => cleanup());
const base = { title: "Delete Cedar keychain?", body: "This can't be undone.", confirmLabel: "Delete product", cancelLabel: "Keep product" };

describe("ConfirmDialog", () => {
  it("renders nothing when closed", () => {
    render(<ConfirmDialog {...base} open={false} onConfirm={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
  it("is a labelled modal alert dialog with focus on the cancel button", () => {
    render(<ConfirmDialog {...base} open destructive onConfirm={vi.fn()} onCancel={vi.fn()} />);
    const dialog = screen.getByRole("alertdialog", { name: "Delete Cedar keychain?" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep product" }));
    expect(screen.getByRole("button", { name: "Delete product" }).className).toContain("sk-btn--danger");
  });
  it("Escape and the cancel button both cancel", () => {
    const onCancel = vi.fn();
    render(<ConfirmDialog {...base} open onConfirm={vi.fn()} onCancel={onCancel} />);
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Keep product" }));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
  it("cannot be confirmed twice while busy", () => {
    const onConfirm = vi.fn();
    const { rerender } = render(<ConfirmDialog {...base} open onConfirm={onConfirm} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete product" }));
    rerender(<ConfirmDialog {...base} open busy onConfirm={onConfirm} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete product" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
  it("confirms once on a double click, before the caller has marked it busy", () => {
    const onConfirm = vi.fn();
    render(<ConfirmDialog {...base} open onConfirm={onConfirm} onCancel={vi.fn()} />);
    const confirm = screen.getByRole("button", { name: "Delete product" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
  it("can be confirmed again after a failed attempt returns it from busy", () => {
    const onConfirm = vi.fn();
    const props = { ...base, open: true, onConfirm, onCancel: vi.fn() };
    const { rerender } = render(<ConfirmDialog {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete product" }));
    rerender(<ConfirmDialog {...props} busy />);
    rerender(<ConfirmDialog {...props} busy={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete product" }));
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });
  it("keeps Tab inside the dialog", () => {
    render(<ConfirmDialog {...base} open onConfirm={vi.fn()} onCancel={vi.fn()} />);
    const confirm = screen.getByRole("button", { name: "Delete product" });
    confirm.focus();
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep product" }));
  });
  it("returns focus to where it was when it closes", () => {
    const trigger = document.createElement("button");
    document.body.appendChild(trigger);
    trigger.focus();
    const { rerender } = render(<ConfirmDialog {...base} open onConfirm={vi.fn()} onCancel={vi.fn()} />);
    rerender(<ConfirmDialog {...base} open={false} onConfirm={vi.fn()} onCancel={vi.fn()} />);
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });
});

describe("ConfirmDialog keyboard reach", () => {
  it("can take focus itself, so Escape still works after a click on its text", () => {
    render(<ConfirmDialog {...base} open onConfirm={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole("alertdialog").getAttribute("tabindex")).toBe("-1");
  });
  it("puts focus back on the cancel button when a failed action stops being busy", () => {
    const props = { ...base, open: true, onConfirm: vi.fn(), onCancel: vi.fn() };
    const { rerender } = render(<ConfirmDialog {...props} />);
    rerender(<ConfirmDialog {...props} busy />);
    // A browser drops focus from a button the moment it is disabled; jsdom does not, so move it by hand.
    const elsewhere = document.createElement("button");
    document.body.appendChild(elsewhere);
    elsewhere.focus();
    rerender(<ConfirmDialog {...props} busy={false} />);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep product" }));
    elsewhere.remove();
  });
  it("can be confirmed again once an async confirm settles, even if the caller never marks it busy", async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    render(<ConfirmDialog {...base} open onConfirm={onConfirm} onCancel={vi.fn()} />);
    const confirm = screen.getByRole("button", { name: "Delete product" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });
});
