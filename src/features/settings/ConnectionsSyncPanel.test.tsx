import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectionView, SyncStatus } from "../../lib/bridge";

const { command } = vi.hoisted(() => ({ command: vi.fn() }));

vi.mock("../../lib/bridge", () => ({
  command,
  accountTypeLabel: (value: string) => value.replaceAll("_", " "),
}));

import { ConnectionsSyncPanel } from "./ConnectionsSyncPanel";

const connection: ConnectionView = {
  id: "conn-1",
  provider: "plaid",
  environment: "sandbox",
  institutionName: "Sandbox Bank",
  status: "healthy",
  lastAttemptAt: "2026-10-24T00:00:00Z",
  lastSuccessAt: "2026-10-24T00:00:00Z",
  sanitizedError: null,
  hasCursor: true,
  accountCount: 1,
  hasToken: true,
  accounts: [
    {
      accountId: "account-1",
      displayName: "Sapphire Reserve",
      issuer: "Sandbox Bank",
      lastFour: "4101",
      accountType: "credit_card",
      currency: "USD",
      archived: false,
      transactionCount: 2,
    },
  ],
};

const plaidStatus = {
  plaid: {
    sandbox: { environment: "sandbox", configured: true, linkAvailable: true, message: null },
    production: {
      environment: "production",
      configured: false,
      linkAvailable: false,
      message: null,
    },
  },
};

function statusWith(connections: ConnectionView[]): SyncStatus {
  return {
    connections,
    recentRuns: [],
    runtime: {
      running: false,
      lastResult: null,
      lastSkipReason: null,
      lastAttemptAt: null,
      lastFinishedAt: null,
    },
    providerLive: true,
  };
}

function renderPanel(readOnly = false) {
  const onSyncFinished = vi.fn();
  render(<ConnectionsSyncPanel onSyncFinished={onSyncFinished} readOnly={readOnly} />);
  return { onSyncFinished };
}

describe("ConnectionsSyncPanel", () => {
  let status: SyncStatus;

  beforeEach(() => {
    status = statusWith([structuredClone(connection)]);
    command.mockReset();
    command.mockImplementation((name: string, payload: unknown) => {
      switch (name) {
        case "sync_status":
          return Promise.resolve(structuredClone(status));
        case "plaid_status":
          return Promise.resolve(structuredClone(plaidStatus));
        case "connection_disconnect":
          status = statusWith([]);
          return Promise.resolve({
            deleted: true,
            deletedTransactions: (payload as { deleteTransactions?: boolean }).deleteTransactions
              ? 2
              : 0,
          });
        case "connection_account_unlink": {
          const { accountId, deleteTransactions } = payload as {
            accountId: string;
            deleteTransactions?: boolean;
          };
          status = statusWith(
            status.connections.map((item) => {
              const accounts = item.accounts.filter((account) => account.accountId !== accountId);
              return { ...item, accounts, accountCount: accounts.length };
            }),
          );
          return Promise.resolve({
            unlinked: true,
            deletedTransactions: deleteTransactions ? 2 : 0,
          });
        }
        case "connection_pause": {
          const { connectionId, deleteTransactions } = payload as {
            connectionId: string;
            deleteTransactions?: boolean;
          };
          status = statusWith(
            status.connections.map((item) =>
              item.id === connectionId ? { ...item, status: "paused" } : item,
            ),
          );
          return Promise.resolve({
            paused: true,
            deletedTransactions: deleteTransactions ? 2 : 0,
          });
        }
        case "connection_resume": {
          const { connectionId } = payload as { connectionId: string };
          status = statusWith(
            status.connections.map((item) =>
              item.id === connectionId ? { ...item, status: "healthy" } : item,
            ),
          );
          return Promise.resolve({ resumed: true });
        }
        default:
          return Promise.reject(new Error(`Unexpected command: ${name}`));
      }
    });
  });

  it("unlinks one account without unlinking its institution", async () => {
    const user = userEvent.setup();
    const { onSyncFinished } = renderPanel();

    expect(await screen.findByText("Sandbox Bank")).toBeInTheDocument();
    await user.click(screen.getByText("1 account"));
    await user.click(
      screen.getByRole("button", { name: "Unlink Sapphire Reserve from Sandbox Bank" }),
    );
    expect(command).not.toHaveBeenCalledWith("connection_account_unlink", expect.anything());

    await user.click(screen.getByRole("button", { name: "Confirm unlink Sapphire Reserve" }));
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith("connection_account_unlink", {
        connectionId: "conn-1",
        accountId: "account-1",
        deleteTransactions: false,
      }),
    );
    expect(command).not.toHaveBeenCalledWith("connection_disconnect", expect.anything());
    expect(await screen.findByText(/Sapphire Reserve unlinked/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Unlink Sapphire Reserve from Sandbox Bank" }),
    ).not.toBeInTheDocument();
    expect(onSyncFinished).toHaveBeenCalledOnce();
  });

  it("unlinks an institution after confirmation", async () => {
    const user = userEvent.setup();
    const { onSyncFinished } = renderPanel();

    expect(await screen.findByText("Sandbox Bank")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Unlink Sandbox Bank institution" }));
    expect(command).not.toHaveBeenCalledWith("connection_disconnect", expect.anything());

    await user.click(screen.getByRole("button", { name: "Confirm unlink Sandbox Bank" }));
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith("connection_disconnect", {
        connectionId: "conn-1",
        deleteTransactions: false,
      }),
    );
    expect(await screen.findByText(/Sandbox Bank unlinked/)).toBeInTheDocument();
    expect(await screen.findByText(/No bank connected yet/)).toBeInTheDocument();
    expect(onSyncFinished).toHaveBeenCalledOnce();
  });

  it("deletes an account's transactions when asked during unlink", async () => {
    const user = userEvent.setup();
    renderPanel();

    expect(await screen.findByText("Sandbox Bank")).toBeInTheDocument();
    await user.click(screen.getByText("1 account"));
    await user.click(
      screen.getByRole("button", { name: "Unlink Sapphire Reserve from Sandbox Bank" }),
    );
    await user.click(screen.getByRole("checkbox", { name: "Also delete 2 transactions" }));
    await user.click(screen.getByRole("button", { name: "Confirm unlink Sapphire Reserve" }));
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith("connection_account_unlink", {
        connectionId: "conn-1",
        accountId: "account-1",
        deleteTransactions: true,
      }),
    );
    expect(
      await screen.findByText(/Sapphire Reserve unlinked\. Deleted 2 transactions\./),
    ).toBeInTheDocument();
  });

  it("deletes linked account transactions when asked during institution unlink", async () => {
    const user = userEvent.setup();
    renderPanel();

    expect(await screen.findByText("Sandbox Bank")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Unlink Sandbox Bank institution" }));
    await user.click(screen.getByRole("checkbox", { name: "Also delete 2 transactions" }));
    await user.click(screen.getByRole("button", { name: "Confirm unlink Sandbox Bank" }));
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith("connection_disconnect", {
        connectionId: "conn-1",
        deleteTransactions: true,
      }),
    );
    expect(
      await screen.findByText(/Sandbox Bank unlinked\. Deleted 2 transactions\./),
    ).toBeInTheDocument();
  });

  it("pauses a Plaid connection and resumes it without creating a new link", async () => {
    const user = userEvent.setup();
    renderPanel();

    expect(await screen.findByText("Sandbox Bank")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Pause" }));
    expect(command).not.toHaveBeenCalledWith("connection_pause", expect.anything());
    await user.click(screen.getByRole("button", { name: "Confirm pause Sandbox Bank" }));
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith("connection_pause", {
        connectionId: "conn-1",
        deleteTransactions: false,
      }),
    );
    expect(await screen.findByText(/Sandbox Bank paused/)).toBeInTheDocument();
    const resume = await screen.findByRole("button", { name: "Resume" });
    expect(screen.queryByRole("button", { name: "Pause" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sync now" })).toBeDisabled();

    await user.click(resume);
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith("connection_resume", { connectionId: "conn-1" }),
    );
    expect(await screen.findByText(/Sandbox Bank resumed/)).toBeInTheDocument();
  });

  it("deletes transactions when asked while pausing", async () => {
    const user = userEvent.setup();
    renderPanel();

    expect(await screen.findByText("Sandbox Bank")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Pause" }));
    await user.click(screen.getByRole("checkbox", { name: "Also delete 2 transactions" }));
    await user.click(screen.getByRole("button", { name: "Confirm pause Sandbox Bank" }));
    await waitFor(() =>
      expect(command).toHaveBeenCalledWith("connection_pause", {
        connectionId: "conn-1",
        deleteTransactions: true,
      }),
    );
    expect(
      await screen.findByText(/Sandbox Bank paused\. Deleted 2 transactions\./),
    ).toBeInTheDocument();
  });

  it("shows linked accounts without unlink controls in read-only mode", async () => {
    const user = userEvent.setup();
    renderPanel(true);

    expect(await screen.findByText("Sandbox Bank")).toBeInTheDocument();
    await user.click(screen.getByText("1 account"));
    expect(screen.getByText("Sapphire Reserve")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Unlink Sapphire Reserve from Sandbox Bank" }),
    ).not.toBeInTheDocument();
  });
});
