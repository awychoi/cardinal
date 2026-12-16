import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BridgeError, type Account } from "../../lib/bridge";
import { AccountForm } from "./AccountForm";

function renderForm() {
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  render(<AccountForm submitLabel="Add account" onSubmit={onSubmit} />);
  return { onSubmit };
}

const EUR_ACCOUNT: Account = {
  id: "aaaaaaaa-0000-4000-8000-000000000007",
  issuer: "Demo Bank",
  displayName: "Euro Travel (demo)",
  lastFour: "9901",
  accountType: "credit_card",
  currency: "EUR",
  creditLimitMinor: 1_000_000,
  includeInOverview: true,
  archived: false,
  sourceKind: "demo",
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
};

describe("AccountForm validation", () => {
  it("shows human field errors, a summary, and focuses the first invalid field", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderForm();

    await user.click(screen.getByRole("button", { name: "Add account" }));

    expect(onSubmit).not.toHaveBeenCalled();
    const summary = screen.getByRole("alert");
    expect(summary).toHaveTextContent("Check these 2 fields before saving.");
    expect(summary).toHaveTextContent("Enter the issuer, for example Chase.");
    expect(summary).toHaveTextContent("Enter a display name, for example Sapphire Reserve.");
    expect(summary).not.toHaveTextContent(/Too small|expected string/i);

    const issuer = screen.getByLabelText("Issuer");
    const displayName = screen.getByLabelText("Display name");
    expect(issuer).toHaveAttribute("required");
    expect(displayName).toHaveAttribute("required");
    expect(issuer).toHaveAttribute("aria-invalid", "true");
    expect(issuer).toHaveAttribute("aria-describedby", "account-issuer-error");
    expect(document.getElementById("account-issuer-error")).toHaveTextContent(
      "Enter the issuer, for example Chase.",
    );
    await waitFor(() => expect(issuer).toHaveFocus());
  });

  it("moves focus to the first remaining invalid field and clears resolved errors", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByRole("button", { name: "Add account" }));
    const issuer = screen.getByLabelText("Issuer");
    await waitFor(() => expect(issuer).toHaveFocus());

    await user.type(issuer, "Chase");
    expect(screen.queryByText("Enter the issuer, for example Chase.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add account" }));

    const displayName = screen.getByLabelText("Display name");
    await waitFor(() => expect(displayName).toHaveFocus());
    expect(screen.getByRole("alert")).toHaveTextContent("Check this field before saving.");
    expect(issuer).toHaveAttribute("aria-invalid", "false");
    expect(issuer).not.toHaveAttribute("aria-describedby");
  });

  it("keeps four-digit validation with a specific message and describedby wiring", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.type(screen.getByLabelText("Issuer"), "Chase");
    await user.type(screen.getByLabelText("Display name"), "Sapphire Reserve");
    await user.type(screen.getByLabelText("Last four digits (optional)"), "12");
    await user.click(screen.getByRole("button", { name: "Add account" }));

    const lastFour = screen.getByLabelText("Last four digits (optional)");
    expect(lastFour).toHaveAttribute("aria-invalid", "true");
    expect(lastFour).toHaveAttribute("aria-describedby", "account-last-four-error");
    expect(document.getElementById("account-last-four-error")).toHaveTextContent(
      "Enter exactly four digits, or leave it blank.",
    );
    await waitFor(() => expect(lastFour).toHaveFocus());
  });

  it("submits a valid payload", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderForm();

    await user.type(screen.getByLabelText("Issuer"), "Chase");
    await user.type(screen.getByLabelText("Display name"), "Sapphire Reserve");
    await user.type(screen.getByLabelText("Last four digits (optional)"), "1234");
    await user.click(screen.getByRole("button", { name: "Add account" }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      issuer: "Chase",
      displayName: "Sapphire Reserve",
      lastFour: "1234",
      currency: "USD",
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("preserves the existing currency when editing a non-USD account", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<AccountForm initial={EUR_ACCOUNT} submitLabel="Save changes" onSubmit={onSubmit} />);

    expect(screen.getByLabelText("Currency")).toHaveValue("EUR");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      displayName: "Euro Travel (demo)",
      currency: "EUR",
    });
  });
});

describe("AccountForm money validation and manual-card disclosure", () => {
  it("rejects a malformed credit limit inline and then saves a grouped decimal", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderForm();
    await user.type(screen.getByLabelText("Issuer"), "Chase");
    await user.type(screen.getByLabelText("Display name"), "Everyday Card");
    const limit = screen.getByLabelText("Credit limit (optional)");
    await user.type(limit, "abc");
    await user.click(screen.getByRole("button", { name: "Add account" }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(limit).toHaveAttribute("aria-invalid", "true");
    expect(limit).toHaveAttribute("aria-describedby", "account-credit-limit-error");
    expect(document.getElementById("account-credit-limit-error")).toHaveTextContent(
      "Enter a valid amount, for example 1,234.56.",
    );
    await waitFor(() => expect(limit).toHaveFocus());
    expect(screen.queryByText(/That request was not valid/)).not.toBeInTheDocument();

    await user.clear(limit);
    await user.type(limit, "1,234.56");
    await user.click(screen.getByRole("button", { name: "Add account" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ creditLimit: "1,234.56" });
  });

  it("rejects a malformed checking balance inline and then saves a plain decimal", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderForm();
    await user.type(screen.getByLabelText("Issuer"), "Local Bank");
    await user.type(screen.getByLabelText("Display name"), "Everyday Checking");
    await user.selectOptions(screen.getByLabelText("Account type"), "checking");
    const balance = screen.getByLabelText("Current balance (optional)");
    await user.type(balance, "12.34.56");
    await user.click(screen.getByRole("button", { name: "Add account" }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(balance).toHaveAttribute("aria-invalid", "true");
    expect(balance).toHaveAttribute("aria-describedby", "account-current-balance-error");
    expect(document.getElementById("account-current-balance-error")).toHaveTextContent(
      "Enter a valid amount, for example 1,234.56.",
    );
    await waitFor(() => expect(balance).toHaveFocus());

    await user.clear(balance);
    await user.type(balance, "1234.56");
    await user.click(screen.getByRole("button", { name: "Add account" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ currentBalance: "1234.56" });
  });

  it("rejects excess precision, zero, and out-of-range money values", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderForm();
    await user.type(screen.getByLabelText("Issuer"), "Chase");
    await user.type(screen.getByLabelText("Display name"), "Precision Card");
    const limit = screen.getByLabelText("Credit limit (optional)");
    const submit = screen.getByRole("button", { name: "Add account" });

    await user.type(limit, "1.005");
    await user.click(submit);
    expect(document.getElementById("account-credit-limit-error")).toHaveTextContent(
      "Use at most 2 decimal places for USD.",
    );

    await user.clear(limit);
    await user.type(limit, "0");
    await user.click(submit);
    expect(document.getElementById("account-credit-limit-error")).toHaveTextContent(
      "Credit limit must be greater than zero.",
    );

    await user.clear(limit);
    await user.type(limit, "10000000000000000.00");
    await user.click(submit);
    expect(document.getElementById("account-credit-limit-error")).toHaveTextContent(
      "Enter an amount within the allowed range.",
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("maps a server invalid_input to the Credit limit field", async () => {
    const user = userEvent.setup();
    const onSubmit = vi
      .fn()
      .mockRejectedValue(new BridgeError("invalid_input", "One or more values were invalid."));
    render(<AccountForm submitLabel="Add account" onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText("Issuer"), "Chase");
    await user.type(screen.getByLabelText("Display name"), "Provider Rejected");
    const limit = screen.getByLabelText("Credit limit (optional)");
    await user.type(limit, "1,234.56");
    await user.click(screen.getByRole("button", { name: "Add account" }));

    await waitFor(() => expect(limit).toHaveAttribute("aria-invalid", "true"));
    expect(limit).toHaveAttribute("aria-describedby", "account-credit-limit-error");
    expect(document.getElementById("account-credit-limit-error")).toHaveTextContent(
      "Enter a valid amount, for example 1,234.56.",
    );
    await waitFor(() => expect(limit).toHaveFocus());
    expect(screen.queryByText(/That request was not valid/)).not.toBeInTheDocument();
  });

  it("maps a server invalid_input to the Current balance field", async () => {
    const user = userEvent.setup();
    const onSubmit = vi
      .fn()
      .mockRejectedValue(new BridgeError("invalid_input", "One or more values were invalid."));
    render(<AccountForm submitLabel="Add account" onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText("Issuer"), "Local Bank");
    await user.type(screen.getByLabelText("Display name"), "Provider Rejected Bank");
    await user.selectOptions(screen.getByLabelText("Account type"), "checking");
    const balance = screen.getByLabelText("Current balance (optional)");
    await user.type(balance, "1234.56");
    await user.click(screen.getByRole("button", { name: "Add account" }));

    await waitFor(() => expect(balance).toHaveAttribute("aria-invalid", "true"));
    expect(balance).toHaveAttribute("aria-describedby", "account-current-balance-error");
    expect(document.getElementById("account-current-balance-error")).toHaveTextContent(
      "Enter a valid amount, for example 1,234.56.",
    );
    await waitFor(() => expect(balance).toHaveFocus());
  });

  it("lets a manual card carry a current balance and choose its currency", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderForm();
    await user.type(screen.getByLabelText("Issuer"), "Chase");
    await user.type(screen.getByLabelText("Display name"), "Manual Card");
    await user.selectOptions(screen.getByLabelText("Currency"), "EUR");
    await user.type(screen.getByLabelText("Current balance (optional)"), "420.50");
    await user.click(screen.getByRole("button", { name: "Add account" }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      accountType: "credit_card",
      currency: "EUR",
      currentBalance: "420.50",
    });
    expect(document.body.textContent ?? "").not.toMatch(/Rust|src\/themes/);
  });

  it("describes provider balances without implementation jargon", () => {
    render(
      <AccountForm
        initial={{ ...EUR_ACCOUNT, accountType: "checking", sourceKind: "provider" }}
        submitLabel="Save changes"
        onSubmit={vi.fn()}
      />,
    );
    expect(
      screen.getByText("Current balances come from your bank connection and can’t be typed here."),
    ).toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toContain("Rust");
  });
});
