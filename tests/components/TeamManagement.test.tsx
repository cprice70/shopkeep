import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const org = vi.hoisted(() => ({
  getFullOrganization: vi.fn(), inviteMember: vi.fn(), cancelInvitation: vi.fn(), removeMember: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/auth/client", () => ({ authClient: { organization: org } }));
vi.mock("react-hot-toast", () => ({ default: toast }));
import TeamManagement from "@/components/TeamManagement";

const future = new Date(Date.now() + 5 * 86_400_000).toISOString();
const data = {
  members: [
    { id: "m1", role: "owner", user: { name: "Owner", email: "owner@example.com" } },
    { id: "m2", role: "staff", user: { name: "Packer", email: "packer@example.com" } },
  ],
  invitations: [{ id: "i1", email: "helper@example.com", status: "pending", expiresAt: future }],
};
beforeEach(() => {
  vi.clearAllMocks();
  org.getFullOrganization.mockResolvedValue({ data, error: null });
  org.removeMember.mockResolvedValue({ error: null });
  org.inviteMember.mockResolvedValue({ error: null });
});
afterEach(() => cleanup());

describe("TeamManagement", () => {
  it("shows roles as labels, not raw values", async () => {
    render(<TeamManagement organizationId="org1" />);
    expect((await screen.findByText("Owner", { selector: ".sk-badge" }))).toBeTruthy();
    expect(screen.getAllByText("Staff", { selector: ".sk-badge" }).length).toBeGreaterThan(0);
    expect(screen.queryByText("staff")).toBeNull();
  });
  it("confirms before removing a member, naming them", async () => {
    render(<TeamManagement organizationId="org1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove packer@example.com" }));
    expect(screen.getByRole("alertdialog", { name: "Remove packer@example.com?" })).toBeTruthy();
    expect(org.removeMember).not.toHaveBeenCalled();
  });
  it("removes once after confirming, even on a double click", async () => {
    render(<TeamManagement organizationId="org1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove packer@example.com" }));
    const confirm = screen.getByRole("button", { name: "Remove member" });
    fireEvent.click(confirm); fireEvent.click(confirm);
    await waitFor(() => expect(org.removeMember).toHaveBeenCalledTimes(1));
    expect(org.removeMember).toHaveBeenCalledWith({ memberIdOrEmail: "m2", organizationId: "org1" });
  });
  it("does not offer to remove the owner", async () => {
    render(<TeamManagement organizationId="org1" />);
    await screen.findByText("owner@example.com");
    expect(screen.queryByRole("button", { name: "Remove owner@example.com" })).toBeNull();
  });
  it("marks a pending invitation and offers its link", async () => {
    render(<TeamManagement organizationId="org1" />);
    expect((await screen.findByText(/^Invited, expires/)).className).toContain("sk-badge--warning");
    expect(screen.getByRole("button", { name: "Copy link for helper@example.com" })).toBeTruthy();
  });
  it("sends an invitation for the typed email as staff", async () => {
    render(<TeamManagement organizationId="org1" />);
    fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "new@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));
    await waitFor(() => expect(org.inviteMember).toHaveBeenCalledWith({ email: "new@example.com", role: "staff", organizationId: "org1" }));
    expect(toast.success).toHaveBeenCalledWith("Invitation sent to new@example.com");
  });
});
