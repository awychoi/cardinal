import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { __resetMockBridge, __setMockSettings, __setMockVaultState } from "../../mocks/bridge";
import { sourceKindLabel } from "../../lib/bridge";
import { AccountManager } from "./AccountManager";

beforeEach(() => {
  __resetMockBridge();
  __setMockSettings({ onboardingCompleted: true });
  __setMockVaultState({ vaultExists: true, unlocked: true });
});

describe("AccountManager", () => {
  it("opens the existing create form for a create request and focuses its heading", async () => {
    const user = userEvent.setup();
    const onHandled = vi.fn();
    const { rerender } = render(
      <AccountManager createRequest={null} onCreateRequestHandled={onHandled} />,
    );
    expect(await screen.findByRole("heading", { name: "All accounts" })).toBeInTheDocument();

    rerender(<AccountManager createRequest={7} onCreateRequestHandled={onHandled} />);
    const heading = await screen.findByRole("heading", { name: "Add an account" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(onHandled).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("heading", { name: "All accounts" })).not.toBeInTheDocument();

    // Repeated activations while already in create mode focus the heading again.
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByRole("heading", { name: "All accounts" })).toBeInTheDocument();
    rerender(<AccountManager createRequest={8} onCreateRequestHandled={onHandled} />);
    const reopened = await screen.findByRole("heading", { name: "Add an account" });
    await waitFor(() => expect(reopened).toHaveFocus());
    expect(onHandled).toHaveBeenCalledTimes(2);
  });

  it("never opens a create form when read-only (demo mode)", async () => {
    const onHandled = vi.fn();
    const { rerender } = render(
      <AccountManager readOnly createRequest={null} onCreateRequestHandled={onHandled} />,
    );
    expect(await screen.findByRole("heading", { name: "All accounts" })).toBeInTheDocument();
    expect(screen.getByText(/Demo accounts are read-only/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add account manually" })).not.toBeInTheDocument();

    rerender(<AccountManager readOnly createRequest={3} onCreateRequestHandled={onHandled} />);
    await waitFor(() => expect(onHandled).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("heading", { name: "All accounts" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Add an account" })).not.toBeInTheDocument();
  });

  it("discloses manual card balance limits in the success message and labels the source", async () => {
    const user = userEvent.setup();
    render(<AccountManager />);
    await screen.findByRole("heading", { name: "All accounts" });
    await user.click(screen.getByRole("button", { name: "Add account manually" }));
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Add an account" })).toHaveFocus(),
    );
    await user.type(screen.getByLabelText("Issuer"), "Local Bank");
    await user.type(screen.getByLabelText("Display name"), "Manual Card");
    await user.click(screen.getByRole("button", { name: "Add account" }));

    expect(
      await screen.findByText(
        /Account added\. Card balances come from a linked bank connection/,
        undefined,
        { timeout: 3000 },
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/payment details don’t set it/)).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Your accounts" });
    expect(table).toHaveTextContent("Manual Card");
    expect(table).toHaveTextContent("Manual");
  });

  it("renders friendly capitalized source labels for every source kind", () => {
    expect(sourceKindLabel("demo")).toBe("Demo");
    expect(sourceKindLabel("manual")).toBe("Manual");
    expect(sourceKindLabel("provider")).toBe("Provider");
    expect(sourceKindLabel("custom_source")).toBe("Custom_source");
  });
});
