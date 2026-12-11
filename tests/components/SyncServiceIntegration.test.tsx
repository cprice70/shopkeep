import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import toast from "react-hot-toast";
import SyncServiceIntegration from "@/components/SyncServiceIntegration";

vi.mock("react-hot-toast", () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));

const CONNECT_URL = "/api/integrations/sync-service/connect";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const connectedBody = {
  connected: true,
  serviceUrl: "https://sync.example.com",
  subscriptionId: "sub_123",
  connectedAt: "2026-09-01T12:00:00.000Z",
  lastPulledAt: "2026-09-22T10:00:00.000Z",
  lastEventAt: "2026-09-22T09:30:00.000Z",
  reauthorizationRequiredAt: null,
  stale: false,
  channels: ["etsy", "amazon"],
};

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  global.fetch = fetchMock as unknown as typeof fetch;
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

afterEach(() => {
  cleanup();
});

async function renderDisconnected() {
  fetchMock.mockResolvedValueOnce(jsonResponse({ connected: false }, 404));
  render(<SyncServiceIntegration />);
  await screen.findByLabelText("Service URL");
}

async function renderConnected(overrides: Record<string, unknown> = {}) {
  fetchMock.mockResolvedValueOnce(jsonResponse({ ...connectedBody, ...overrides }));
  render(<SyncServiceIntegration />);
  await screen.findByText("Last Pulled");
}

function fillForm() {
  fireEvent.change(screen.getByLabelText("Service URL"), { target: { value: "https://sync.example.com" } });
  fireEvent.change(screen.getByLabelText("Subscription ID"), { target: { value: "sub_abc" } });
  fireEvent.change(screen.getByLabelText("Pull Token"), { target: { value: "pull-token-value" } });
  fireEvent.change(screen.getByLabelText("Signing Secret"), { target: { value: "signing-secret-value" } });
}

/** A healthy connection keeps the credential form behind a closed "Replace credentials" disclosure. */
function expectCredentialFormCollapsed() {
  const details = screen.getByText("Replace credentials").closest("details");
  expect(details).toBeTruthy();
  expect(details!.open).toBe(false);
  expect(details!.contains(screen.getByLabelText("Service URL"))).toBe(true);
  expect(screen.getByRole("button", { name: "Replace Sync Service Credentials", hidden: true })).toBeTruthy();
}

describe("SyncServiceIntegration", () => {
  it("shows Loading... while the status request is in flight", async () => {
    let resolveFetch: (r: Response) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => (resolveFetch = resolve)));

    render(<SyncServiceIntegration />);
    expect(screen.getByText("Loading...")).toBeTruthy();
    expect(screen.queryByLabelText("Service URL")).toBeNull();

    resolveFetch(jsonResponse({ connected: false }, 404));
    await screen.findByLabelText("Service URL");
    expect(screen.queryByText("Loading...")).toBeNull();
  });

  it("renders the connect form with four fields and a submit button on a 404", async () => {
    await renderDisconnected();

    expect(fetchMock).toHaveBeenCalledWith(CONNECT_URL);
    expect(screen.getByLabelText("Service URL")).toBeTruthy();
    expect(screen.getByLabelText("Subscription ID")).toBeTruthy();
    expect(screen.getByLabelText("Pull Token")).toBeTruthy();
    expect(screen.getByLabelText("Signing Secret")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Connect Sync Service" })).toBeTruthy();
  });

  it("renders Pull Token and Signing Secret as password inputs", async () => {
    await renderDisconnected();

    expect(screen.getByLabelText("Pull Token").getAttribute("type")).toBe("password");
    expect(screen.getByLabelText("Signing Secret").getAttribute("type")).toBe("password");
  });

  it("shows connection details and joined channels when connected", async () => {
    await renderConnected();

    expect(screen.getByText("Connected")).toBeTruthy();
    expect(screen.getByText("Last Pulled")).toBeTruthy();
    expect(screen.getByText("Last Event")).toBeTruthy();
    expect(screen.getByText(new Date(connectedBody.connectedAt).toLocaleString())).toBeTruthy();
    expect(screen.getByText(new Date(connectedBody.lastPulledAt).toLocaleString())).toBeTruthy();
    expect(screen.getByText(new Date(connectedBody.lastEventAt).toLocaleString())).toBeTruthy();
    expect(screen.getByText("etsy, amazon")).toBeTruthy();
    expectCredentialFormCollapsed();
  });

  it("shows None yet when the channels array is empty", async () => {
    await renderConnected({ channels: [] });

    expect(screen.getByText("None yet")).toBeTruthy();
  });

  it("shows the stale warning when stale is true", async () => {
    await renderConnected({ stale: true });

    expect(screen.getByText("No data has been pulled in over 15 minutes.")).toBeTruthy();
    expect(screen.queryByText(/rejected this connection/)).toBeNull();
  });

  it("shows no warning when the connection is fresh", async () => {
    await renderConnected();

    expect(screen.queryByText(/No data has been pulled in/)).toBeNull();
    expect(screen.queryByText(/rejected this connection/)).toBeNull();
  });

  it("shows the reauthorization warning and not the stale warning when reauthorizationRequiredAt is set", async () => {
    await renderConnected({ stale: true, reauthorizationRequiredAt: "2026-09-22T11:00:00.000Z" });

    expect(screen.getByText(/rejected this connection's credentials/)).toBeTruthy();
    expect(screen.queryByText("No data has been pulled in over 15 minutes.")).toBeNull();
  });

  it("offers the connect form as Reconnect when the connection needs reauthorization", async () => {
    await renderConnected({ stale: true, reauthorizationRequiredAt: "2026-09-22T11:00:00.000Z" });

    expect(screen.getByText(/rejected this connection's credentials/)).toBeTruthy();
    expect(screen.queryByText("No data has been pulled in over 15 minutes.")).toBeNull();
    expect(screen.getByRole("heading", { name: "Reconnect" })).toBeTruthy();
    expect(screen.getByLabelText("Service URL")).toBeTruthy();
    expect(screen.getByLabelText("Subscription ID")).toBeTruthy();
    expect(screen.getByLabelText("Pull Token")).toBeTruthy();
    expect(screen.getByLabelText("Signing Secret")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reconnect Sync Service" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Connect Sync Service" })).toBeNull();
  });

  it("keeps input focus and value while typing into the reconnect form", async () => {
    await renderConnected({ reauthorizationRequiredAt: "2026-09-22T11:00:00.000Z" });

    const input = screen.getByLabelText("Service URL") as HTMLInputElement;
    input.focus();
    fireEvent.change(input, { target: { value: "https://sync.example.com" } });

    expect(screen.getByLabelText("Service URL")).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("https://sync.example.com");
  });

  it("POSTs the typed values from the reconnect form, toasts success, and re-fetches status", async () => {
    await renderConnected({ reauthorizationRequiredAt: "2026-09-22T11:00:00.000Z" });
    fetchMock.mockResolvedValueOnce(jsonResponse({ connected: true }, 200));
    fetchMock.mockResolvedValueOnce(jsonResponse(connectedBody));

    fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Reconnect Sync Service" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Sync service connected"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));

    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe(CONNECT_URL);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      serviceUrl: "https://sync.example.com",
      subscriptionId: "sub_abc",
      pullToken: "pull-token-value",
      signingSecret: "signing-secret-value",
    });
    expect(fetchMock.mock.calls[2]).toEqual([CONNECT_URL]);
    expect(toast.error).not.toHaveBeenCalled();

    // Re-fetched status is healthy, so the open Reconnect section goes away
    // and the form is back behind the collapsed "Replace credentials".
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Reconnect" })).toBeNull());
    expectCredentialFormCollapsed();
  });

  it("keeps credential replacement collapsed for a stale connection that has not been rejected", async () => {
    await renderConnected({ stale: true });

    expect(screen.getByText("No data has been pulled in over 15 minutes.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Reconnect" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reconnect Sync Service" })).toBeNull();
    expectCredentialFormCollapsed();
  });

  it("replaces a healthy connection's credentials from the collapsed form", async () => {
    await renderConnected();
    fetchMock.mockResolvedValueOnce(jsonResponse({ connected: true }, 200));
    fetchMock.mockResolvedValueOnce(jsonResponse(connectedBody));

    fireEvent.click(screen.getByText("Replace credentials"));
    fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Replace Sync Service Credentials" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Sync service connected"));
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe(CONNECT_URL);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body).subscriptionId).toBe("sub_abc");
  });

  it("POSTs the typed values as JSON to the connect route", async () => {
    await renderDisconnected();
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "nope" }, 400));

    fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Connect Sync Service" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe(CONNECT_URL);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(init.body)).toEqual({
      serviceUrl: "https://sync.example.com",
      subscriptionId: "sub_abc",
      pullToken: "pull-token-value",
      signingSecret: "signing-secret-value",
    });
  });

  it("shows the server's error via toast.error on a non-ok response and keeps the form", async () => {
    await renderDisconnected();
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Could not verify sync service credentials" }, 400));

    fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Connect Sync Service" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not verify sync service credentials"));
    expect(toast.success).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText("Service URL")).toBeTruthy();
  });

  it("toasts success and re-fetches status after a successful connect", async () => {
    await renderDisconnected();
    fetchMock.mockResolvedValueOnce(jsonResponse({ connected: true }, 200));
    fetchMock.mockResolvedValueOnce(jsonResponse(connectedBody));

    fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Connect Sync Service" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Sync service connected"));
    await screen.findByText("etsy, amazon");

    expect(toast.error).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2]).toEqual([CONNECT_URL]);
  });

  it("clears the secret fields after a successful connect and never renders them", async () => {
    await renderDisconnected();
    fetchMock.mockResolvedValueOnce(jsonResponse({ connected: true }, 200));
    // Status still reports disconnected, so the form stays mounted and its state is observable.
    fetchMock.mockResolvedValueOnce(jsonResponse({ connected: false }, 404));

    fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Connect Sync Service" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const pullToken = (await screen.findByLabelText("Pull Token")) as HTMLInputElement;
    await waitFor(() => expect(pullToken.value).toBe(""));
    expect((screen.getByLabelText("Signing Secret") as HTMLInputElement).value).toBe("");
    expect(document.body.textContent).not.toContain("pull-token-value");
    expect(document.body.textContent).not.toContain("signing-secret-value");
  });
});
