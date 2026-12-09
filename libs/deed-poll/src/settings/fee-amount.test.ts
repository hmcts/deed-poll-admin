import { describe, expect, it } from "vitest";
import { penceFromPounds, poundsFromPence } from "./fee-amount.js";

describe("settings/fee-amount", () => {
  describe("penceFromPounds", () => {
    it.each([
      ["12", 1200],
      ["12.5", 1250],
      ["12.50", 1250],
      ["0.01", 1],
      ["1000", 100000],
      ["1000.00", 100000],
      [" 13 ", 1300]
    ])("should read %j as %i pence", (text, pence) => {
      // Act
      const result = penceFromPounds(text);

      // Assert
      expect(result).toBe(pence);
    });

    it.each(["0", "0.00", "1000.01", "12.505", "-1", "£12", "1,000", "1e2", " ", "", "abc", "12.", ".5", "+12", "10000"])("should refuse %j", (text) => {
      // Act
      const result = penceFromPounds(text);

      // Assert
      expect(result).toBeNull();
    });
  });

  describe("poundsFromPence", () => {
    it.each([
      [1300, "13.00"],
      [1, "0.01"],
      [1250, "12.50"],
      [100000, "1000.00"]
    ])("should show %i pence as %s", (pence, pounds) => {
      // Act
      const result = poundsFromPence(pence);

      // Assert
      expect(result).toBe(pounds);
    });
  });
});
