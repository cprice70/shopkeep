// @vitest-environment node
import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";
import { isPublicPath } from "@/lib/auth/redirects";

describe("middleware", () => {
  it("redirects an unauthenticated page request to /login with next", () => {
    const request = new NextRequest("http://localhost:3000/dashboard/orders?x=1");
    const response = middleware(request);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/login?next=%2Fdashboard%2Forders%3Fx%3D1"
    );
  });

  it("redirects an unauthenticated request to / without a next param", () => {
    const request = new NextRequest("http://localhost:3000/");
    const response = middleware(request);
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location")!);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.has("next")).toBe(false);
  });

  it("returns 401 JSON for an unauthenticated API request", async () => {
    const request = new NextRequest("http://localhost:3000/api/products");
    const response = middleware(request);
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("passes through when the better-auth session cookie is present", () => {
    const request = new NextRequest("http://localhost:3000/dashboard", {
      headers: { cookie: "better-auth.session_token=abc.def" },
    });
    const response = middleware(request);
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("passes through when the secure session cookie is present", () => {
    const request = new NextRequest("http://localhost:3000/dashboard", {
      headers: { cookie: "__Secure-better-auth.session_token=abc.def" },
    });
    const response = middleware(request);
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("passes through public paths without a cookie", () => {
    for (const pathname of ["/login", "/api/auth/sign-in/email", "/api/webhooks/shopify", "/api/cron/sync"]) {
      const request = new NextRequest(`http://localhost:3000${pathname}`);
      const response = middleware(request);
      expect(response.headers.get("x-middleware-next"), pathname).toBe("1");
    }
  });
});

describe("isPublicPath additional cases", () => {
  it("allows a trailing-slash auth page and the bare webhooks prefix", () => {
    expect(isPublicPath("/login/")).toBe(true);
    expect(isPublicPath("/api/webhooks")).toBe(true);
  });
});
