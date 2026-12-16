import { describe, expect, it } from "vitest";
import { command, usingMockBridge } from "./index";
import { isCommandName, zAppInfo, zVaultState } from "./contract";
import { BridgeError, friendlyError, toBridgeError } from "./errors";

describe("bridge contract", () => {
  it("uses the mock only in development test mode", () => {
    expect(usingMockBridge).toBe(true);
  });

  it("round-trips a typed command", async () => {
    const info = await command("app_info", {});
    expect(zAppInfo.parse(info).name).toBe("Cardinal");
    const status = await command("vault_status", {});
    expect(zVaultState.parse(status).mode).toBe("real");
  });

  it("rejects unknown command names before dispatch", async () => {
    expect(isCommandName("run_sql")).toBe(false);
    await expect(command("run_sql" as never, {})).rejects.toBeInstanceOf(BridgeError);
  });

  it("rejects an invalid request payload", async () => {
    await expect(command("app_info", { extra: true } as never)).rejects.toMatchObject({
      code: "invalid_input",
    });
  });

  it("round-trips spend history through the mock bridge", async () => {
    await command("vault_unlock", {});
    const history = await command("spend_history", { months: 12, endMonth: "2026-10" });
    expect(history.currency).toBe("USD");
    expect(history.startMonth).toBe("2025-11");
    expect(history.endMonth).toBe("2026-10");
    expect(history.months).toHaveLength(12);

    const dashboard = await command("dashboard_get", { month: "2026-10" });
    expect(history.months[11].netMinor).toBe(dashboard.summary.netSpendingMinor);
  });

  it("validates and round-trips the saved overview layout", async () => {
    await command("vault_unlock", {});
    const layout = {
      version: 2 as const,
      cards: [{ kind: "trend", x: 4, y: 14, width: 8, height: 5, collapsed: false }],
    };
    const saved = await command("settings_update", { overviewLayout: layout });
    expect(saved.settings.overviewLayout).toEqual(layout);
    const fetched = await command("settings_get", {});
    expect(fetched.settings.overviewLayout).toEqual(layout);

    await expect(
      command("settings_update", {
        overviewLayout: {
          version: 2,
          cards: [{ kind: "trend", x: 5, y: 14, width: 0, height: 5, collapsed: false }],
        },
      } as never),
    ).rejects.toMatchObject({ code: "invalid_input" });

    await expect(
      command("settings_update", {
        overviewLayout: {
          version: 2,
          cards: [{ kind: "trend", x: 10, y: 0, width: 5, height: 5, collapsed: false }],
        },
      } as never),
    ).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("validates and round-trips closed months in settings", async () => {
    await command("vault_unlock", {});
    const initial = await command("settings_get", {});
    expect(initial.settings.closedMonths).toEqual([]);

    const closed = {
      month: "2026-10",
      closedAt: "2026-11-01T12:00:00Z",
      grossPurchasesMinor: 100_000,
      refundsMinor: -5_000,
      feesInterestMinor: 1_200,
      netSpendingMinor: 96_200,
      netPositionMinor: 250_000,
      cashMinor: 400_000,
      cardDebtMinor: 150_000,
      note: "  October close  ",
    };
    const saved = await command("settings_update", { closedMonths: [closed] });
    expect(saved.settings.closedMonths[0]).toMatchObject({
      month: "2026-10",
      note: "October close",
      netPositionMinor: 250_000,
    });
    const fetched = await command("settings_get", {});
    expect(fetched.settings.closedMonths).toEqual(saved.settings.closedMonths);

    const emptyNote = await command("settings_update", {
      closedMonths: [{ ...closed, month: "2026-11", note: "   " }],
    });
    expect(emptyNote.settings.closedMonths[0].note).toBeNull();

    const badMonths = [
      { ...closed, month: "2026-13" },
      { ...closed, closedAt: "not-a-timestamp" },
      { ...closed, note: "x".repeat(281) },
      { ...closed, grossPurchasesMinor: 1_000_000_000_001 },
    ];
    for (const bad of badMonths) {
      await expect(
        command("settings_update", { closedMonths: [bad] } as never),
      ).rejects.toMatchObject({ code: "invalid_input" });
    }
    await expect(
      command("settings_update", {
        closedMonths: [closed, { ...closed, month: "2026-10" }],
      } as never),
    ).rejects.toMatchObject({ code: "invalid_input" });
    await expect(
      command("settings_update", {
        closedMonths: Array.from({ length: 13 }, (_, index) => ({
          ...closed,
          month: `${2025 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`,
        })),
      } as never),
    ).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("searches ledger rows across dates and accounts", async () => {
    await command("vault_unlock", {});
    const result = await command("ledger_search", { query: "  COFFEE  " });
    expect(result.total).toBeGreaterThan(0);
    expect(result.rows.length).toBeGreaterThan(0);
    expect(result.rows.length).toBeLessThanOrEqual(20);
    for (const row of result.rows) {
      expect(
        row.merchant.toLowerCase().includes("coffee") ||
          row.rawDescription.toLowerCase().includes("coffee"),
      ).toBe(true);
    }
    const limited = await command("ledger_search", { query: "coffee", limit: 1 });
    expect(limited.rows).toHaveLength(1);
    expect(limited.total).toBe(result.total);
    expect(limited.rows[0].id).toBe(result.rows[0].id);

    await expect(command("ledger_search", { query: "   " })).rejects.toMatchObject({
      code: "invalid_input",
    });
    await expect(command("ledger_search", { query: "x".repeat(121) })).rejects.toMatchObject({
      code: "invalid_input",
    });
    await expect(command("ledger_search", { query: "coffee", limit: 0 })).rejects.toMatchObject({
      code: "invalid_input",
    });
    await expect(command("ledger_search", { query: "coffee", limit: 51 })).rejects.toMatchObject({
      code: "invalid_input",
    });
  });

  it("previews merchant rules without creating them", async () => {
    await command("vault_unlock", {});
    const before = await command("merchant_rules_list", {});
    const rule = {
      matchType: "contains" as const,
      matchText: "coffee",
      canonicalMerchant: "Coffee",
      category: "Dining",
      priority: 100,
      enabled: true,
    };
    const preview = await command("merchant_rule_preview", rule);
    expect(preview.matchedCount).toBeGreaterThan(0);
    const after = await command("merchant_rules_list", {});
    expect(after.rules).toHaveLength(before.rules.length);

    await expect(
      command("merchant_rule_preview", { ...rule, matchType: "regex" } as never),
    ).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("computes card statement cycles from provider payment data", async () => {
    await command("vault_unlock", {});
    const view = await command("card_cycles", {});
    expect(view.asOfDate).toBe("2026-10-23");
    expect(view.cycles.length).toBeGreaterThan(0);
    const card = view.cycles.find(
      (cycle) => cycle.accountId === "aaaaaaaa-0000-4000-8000-000000000001",
    );
    expect(card?.statementIssueDate).toBe("2026-10-05");
    expect(card?.nextClosingDate).toBe("2026-11-05");
    expect(card?.spendSinceStatementMinor).not.toBeNull();
    expect(card?.rowCount).toBeGreaterThan(0);

    const manual = view.cycles.find(
      (cycle) => cycle.accountId === "aaaaaaaa-0000-4000-8000-000000000006",
    );
    expect(manual?.statementIssueDate).toBeNull();
    expect(manual?.spendSinceStatementMinor).toBeNull();
    expect(manual?.rowCount).toBe(0);
    expect(
      view.cycles.some((cycle) => cycle.accountId === "aaaaaaaa-0000-4000-8000-000000000009"),
    ).toBe(false);
  });

  it("stores the CSV mapping on import batches", async () => {
    await command("vault_unlock", {});
    const accounts = await command("accounts_list", {});
    const accountId = accounts.accounts[0].id;
    await command("import_choose_file", { accountId });
    const mapping = {
      dateColumn: 0,
      descriptionColumn: 1,
      amountColumn: 2,
      debitColumn: null,
      creditColumn: null,
      categoryColumn: 3,
      sourceIdColumn: 4,
      dateFormat: "iso" as const,
      signConvention: "signed_amount" as const,
      creditType: "refund" as const,
    };
    await command("import_validate", { jobId: "mock-import-job", mapping });
    const committed = await command("import_commit", {
      jobId: "mock-import-job",
      mapping,
      acceptReview: false,
    });
    const batches = await command("import_batches_list", {});
    const batch = batches.batches.find((item) => item.id === committed.batchId);
    expect(batch?.mapping).toEqual(mapping);
  });

  it("rejects invalid spend history requests", async () => {
    await expect(command("spend_history", { months: 0 })).rejects.toMatchObject({
      code: "invalid_input",
    });
    await expect(command("spend_history", { months: 25 })).rejects.toMatchObject({
      code: "invalid_input",
    });
    await expect(command("spend_history", { endMonth: "2026-13" })).rejects.toMatchObject({
      code: "invalid_input",
    });
  });

  it("keeps the restore preview and result free of paths and secret fields", async () => {
    await command("vault_unlock", {});
    const preview = await command("backup_restore_prepare", {});
    const previewText = JSON.stringify(preview).toLowerCase();
    expect(previewText).not.toContain("path");
    expect(previewText).not.toContain("passphrase");
    expect(previewText).not.toContain("password");
    expect(preview.backup.id).not.toContain("/");
    expect(preview.backup.id).not.toContain("\\");

    const result = await command("backup_restore_apply", {
      scope: "full",
      confirmation: "replace",
    });
    const resultText = JSON.stringify(result).toLowerCase();
    expect(resultText).not.toContain("path");
    expect(resultText).not.toContain("passphrase");
    expect(resultText).not.toContain("password");
    expect(result.preRestoreBackupId).toBeTruthy();
    expect(result.preRestoreProtection).toBe("current");
    expect(result.adoptedBackupKey).toBe(false);
  });

  it("requires the typed confirmation before a replacing restore", async () => {
    await command("vault_unlock", {});
    await command("backup_restore_prepare", {});
    await expect(command("backup_restore_apply", { scope: "full" })).rejects.toMatchObject({
      code: "invalid_input",
    });
  });

  it("keeps Sandbox and Trial/Production Plaid credentials and links separate", async () => {
    await command("vault_unlock", {});
    const initial = await command("plaid_status", {});
    expect(initial.plaid.sandbox.configured).toBe(false);
    expect(initial.plaid.production.configured).toBe(false);

    const saved = await command("plaid_setup", { environment: "production" });
    expect(saved.plaid.production.configured).toBe(true);
    expect(saved.plaid.sandbox.configured).toBe(false);
    await expect(command("plaid_test", { environment: "sandbox" })).rejects.toMatchObject({
      code: "provider_not_configured",
    });

    const started = await command("plaid_link_start", { environment: "production" });
    expect(started.link.environment).toBe("production");
    const linked = await command("plaid_link_status", {});
    expect(linked.link.state).toBe("linked");
    expect(linked.link.message).toContain("Trial / Production Item linked");

    const sync = await command("sync_status", {});
    expect(sync.connections).toHaveLength(1);
    expect(sync.connections[0].environment).toBe("production");
    expect(sync.providerLive).toBe(true);
  });

  it("removes the old portable-export action and keeps retired backups separate", async () => {
    expect(isCommandName("portable_export")).toBe(false);
    expect(isCommandName("backup_restore")).toBe(false);
    await command("vault_unlock", {});
    const retired = await command("backup_list_retired", {});
    expect(retired.backups).toEqual([]);
  });

  it("normalizes unknown errors without leaking their text", () => {
    const err = toBridgeError(new Error("secret=abc123"));
    expect(err.code).toBe("bridge_error");
    expect(err.message).not.toContain("abc123");
  });

  it("never renders a raw server message, even if it contains a sentinel", () => {
    const sentinel = "SENTINEL-PASSPHRASE-do-not-render";
    const message = friendlyError(new BridgeError("wrong_passphrase", sentinel));
    expect(message).not.toContain(sentinel);
    expect(message).toMatch(/passphrase/i);
  });
});
