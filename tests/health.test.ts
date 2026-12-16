import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";

const app = createApp();

describe("health", () => {
  it("returns ok", async () => {
    const response = await app.request("/health");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("returns not found for an unknown path", async () => {
    const response = await app.request("/missing");

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: { code: "NOT_FOUND", message: "Not found." },
    });
  });
});
