import express from "express";
import supertest from "supertest";
import { describe, expect, it } from "vitest";
import { ADMIN_RESPONSE_HEADER, markAdminResponses } from "./admin-response-marker.js";

describe("markAdminResponses", () => {
  it("should mark an ordinary answer and an error page alike", async () => {
    // Arrange
    const app = express();
    app.use(markAdminResponses());
    app.get("/ok", (_req, res) => {
      res.send("ok");
    });
    app.get("/broken", () => {
      throw new Error("broken");
    });

    // Act
    const ok = await supertest(app).get("/ok");
    const broken = await supertest(app).get("/broken");
    const missing = await supertest(app).get("/missing");

    // Assert
    expect(ok.headers[ADMIN_RESPONSE_HEADER.toLowerCase()]).toBe("1");
    expect(broken.status).toBe(500);
    expect(broken.headers[ADMIN_RESPONSE_HEADER.toLowerCase()]).toBe("1");
    expect(missing.status).toBe(404);
    expect(missing.headers[ADMIN_RESPONSE_HEADER.toLowerCase()]).toBe("1");
  });
});
