import { describe, expect, it } from "vitest";
import { securityEventLabel, securityOutcomeLabel } from "./securityEventLabels";

describe("security event labels", () => {
  it("maps stored event slugs to readable labels", () => {
    expect(securityEventLabel("vault_created")).toBe("Vault created");
    expect(securityEventLabel("unlock_success")).toBe("Vault unlocked");
    expect(securityEventLabel("demo_reset")).toBe("Demo data reset");
    expect(securityEventLabel("settings_changed")).toBe("Settings changed");
  });

  it("humanizes unknown future event slugs instead of showing snake_case", () => {
    expect(securityEventLabel("provider_reconnected")).toBe("Provider reconnected");
    expect(securityEventLabel("")).toBe("Security event");
  });

  it("capitalizes outcomes", () => {
    expect(securityOutcomeLabel("success")).toBe("Success");
    expect(securityOutcomeLabel("failure")).toBe("Failure");
    expect(securityOutcomeLabel("info")).toBe("Info");
  });
});
