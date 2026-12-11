import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SecondStepBanner } from "@/components/dashboard/SecondStepBanner";

afterEach(() => cleanup());

describe("SecondStepBanner", () => {
  it("reminds an owner without the authenticator app, with a way to set it up", () => {
    render(<SecondStepBanner role="owner" secondStepOn={false} />);
    expect(screen.getByText(/add a second step to your sign-in/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Set it up" }).getAttribute("href")).toBe("/dashboard/account");
  });

  it("shows nothing to an owner who has it on", () => {
    const { container } = render(<SecondStepBanner role="owner" secondStepOn />);
    expect(container.textContent).toBe("");
  });

  it("shows nothing to staff", () => {
    const { container } = render(<SecondStepBanner role="staff" secondStepOn={false} />);
    expect(container.textContent).toBe("");
  });
});
