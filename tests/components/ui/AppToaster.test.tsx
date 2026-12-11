import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const toasterProps = vi.hoisted(() => ({ value: null as null | { toastOptions?: { style?: Record<string, unknown> } } }));
vi.mock("react-hot-toast", () => ({
  Toaster: (props: { toastOptions?: { style?: Record<string, unknown> } }) => {
    toasterProps.value = props;
    return null;
  },
}));
import { AppToaster } from "@/components/ui";

afterEach(() => cleanup());

describe("AppToaster", () => {
  it("styles toasts inline with tokens, since the library's own styles outrank a class", () => {
    render(<AppToaster />);
    expect(toasterProps.value?.toastOptions?.style).toMatchObject({
      background: "var(--ink)",
      color: "var(--bg)",
      borderRadius: "var(--radius-md)",
      boxShadow: "var(--shadow-md)",
    });
  });
});
