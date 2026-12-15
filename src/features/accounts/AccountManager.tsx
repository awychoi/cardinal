import { useCallback, useEffect, useRef, useState } from "react";
import {
  accountTypeLabel,
  BridgeError,
  command,
  isDepositoryAccount,
  sourceKindLabel,
  type Account,
  type AccountPayload,
} from "../../lib/bridge";
import { friendlyError } from "../../lib/bridge/errors";
import { Button } from "../../components/Button";
import { AccountForm } from "./AccountForm";
import { PaymentDetailsForm } from "./PaymentDetailsForm";

type Mode =
  | { kind: "list" }
  | { kind: "create" }
  | { kind: "edit"; account: Account }
  | { kind: "payment"; account: Account };

function accountMeta(account: Account): string {
  return [
    account.issuer,
    account.lastFour ? `•••• ${account.lastFour}` : null,
    accountTypeLabel(account.accountType),
  ]
    .filter((value): value is string => Boolean(value))
    .join(" · ");
}

export function AccountManager({
  onChanged,
  readOnly = false,
  createRequest = null,
  onCreateRequestHandled,
  refreshKey = 0,
}: {
  onChanged?: () => void;
  readOnly?: boolean;
  /** New non-null values ask the manager to open the create form. */
  createRequest?: number | null;
  onCreateRequestHandled?: () => void;
  /** Remount-free refresh trigger, used when demo data is recreated. */
  refreshKey?: number;
}) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [mode, setMode] = useState<Mode>(() =>
    createRequest !== null && !readOnly ? { kind: "create" } : { kind: "list" },
  );
  const [includeArchived, setIncludeArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [archiving, setArchiving] = useState<string | null>(null);
  const panelHeadingRef = useRef<HTMLHeadingElement>(null);
  const previousMode = useRef<Mode["kind"]>("list");
  const handledCreateRequest = useRef<number | null>(null);

  const focusPanelHeading = useCallback(() => {
    const heading = panelHeadingRef.current;
    if (!heading) return;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView?.({ block: "center", behavior: "auto" });
  }, []);

  // Opening or closing the account form is a real view change for keyboard
  // users: land them on the new heading instead of letting focus fall to body.
  useEffect(() => {
    const previous = previousMode.current;
    previousMode.current = mode.kind;
    if (previous === mode.kind) return;
    const focusHeading = () => focusPanelHeading();
    if (typeof window.requestAnimationFrame === "function")
      window.requestAnimationFrame(focusHeading);
    else window.setTimeout(focusHeading, 0);
  }, [mode.kind, focusPanelHeading]);

  // A navigation request from an Add account CTA opens the existing create
  // form directly. Repeated requests focus the heading again, even if the form
  // is already open, and read-only managers consume the request without acting.
  useEffect(() => {
    if (createRequest === null || handledCreateRequest.current === createRequest) return;
    handledCreateRequest.current = createRequest;
    if (!readOnly) {
      setMode({ kind: "create" });
      const focusHeading = () => focusPanelHeading();
      if (typeof window.requestAnimationFrame === "function")
        window.requestAnimationFrame(focusHeading);
      else window.setTimeout(focusHeading, 0);
    }
    onCreateRequestHandled?.();
  }, [createRequest, readOnly, onCreateRequestHandled, focusPanelHeading]);

  const load = useCallback(async (showArchived: boolean) => {
    try {
      const result = await command("accounts_list", { includeArchived: showArchived });
      setAccounts(result.accounts);
      setError(null);
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(includeArchived);
  }, [includeArchived, load, refreshKey]);

  async function submit(payload: AccountPayload) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (mode.kind === "edit") {
        await command("account_update", { id: mode.account.id, account: payload });
        setMessage("Account updated.");
      } else {
        await command("account_create", payload);
        setMessage(
          isDepositoryAccount(payload.accountType)
            ? "Account added."
            : "Account added. Card balances come from a linked bank connection, so this manual card has no current balance until you link a bank; payment details don’t set it.",
        );
      }
      setMode({ kind: "list" });
      await load(includeArchived);
      onChanged?.();
    } catch (caught) {
      if (caught instanceof BridgeError && caught.code === "invalid_input") throw caught;
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function archive(account: Account, archived: boolean) {
    setBusy(true);
    setError(null);
    try {
      await command("account_archive", { id: account.id, archived });
      setMessage(archived ? "Account archived." : "Account restored.");
      setArchiving(null);
      await load(includeArchived);
      onChanged?.();
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  const heading =
    mode.kind === "create"
      ? "Add an account"
      : mode.kind === "edit"
        ? "Edit account"
        : mode.kind === "payment"
          ? "Payment details"
          : "All accounts";
  const intro =
    mode.kind === "create"
      ? "No bank connection needed. Connect or import from the tabs above."
      : mode.kind === "edit"
        ? "Edit this account’s details; past transactions keep their records."
        : mode.kind === "payment"
          ? `Optional statement and due-date facts for ${mode.account.displayName}. They survive syncs.`
          : "Every account in one list, with its data source.";

  return (
    <section className="panel panel-wide" aria-labelledby="accounts-title">
      <div className="panel-heading">
        <div>
          <h2 id="accounts-title" ref={panelHeadingRef} tabIndex={-1}>
            {heading}
          </h2>
          <p className="fine-print">{intro}</p>
        </div>
        {mode.kind === "list" && !readOnly ? (
          <Button variant="secondary" onClick={() => setMode({ kind: "create" })}>
            Add account manually
          </Button>
        ) : null}
      </div>

      {message ? (
        <p className="inline-notice" role="status">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="inline-error" role="alert">
          {error}
        </p>
      ) : null}

      {readOnly ? (
        <p className="fine-print">
          Demo accounts are read-only. They come from synthetic fixtures and are recreated by “Reset
          demo”.
        </p>
      ) : null}

      {mode.kind === "create" ? (
        <AccountForm
          submitLabel="Add account"
          busy={busy}
          onSubmit={submit}
          onCancel={() => setMode({ kind: "list" })}
        />
      ) : mode.kind === "edit" ? (
        <AccountForm
          initial={mode.account}
          submitLabel="Save changes"
          busy={busy}
          onSubmit={submit}
          onCancel={() => setMode({ kind: "list" })}
        />
      ) : mode.kind === "payment" ? (
        <PaymentDetailsForm
          accountId={mode.account.id}
          onChanged={() => onChanged?.()}
          onClose={() => setMode({ kind: "list" })}
        />
      ) : (
        <>
          {loading && accounts.length === 0 ? (
            <p className="muted">Loading accounts…</p>
          ) : accounts.length === 0 ? (
            <p className="muted">
              No accounts yet. Add one manually, connect a bank under Bank connections, or import a
              CSV file.
            </p>
          ) : (
            <table className="accounts-table">
              <caption className="sr-only">Your accounts</caption>
              <thead>
                <tr>
                  <th scope="col">Account</th>
                  <th scope="col">Source</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((account) => (
                  <tr key={account.id} className={account.archived ? "row-archived" : undefined}>
                    <td>
                      <span className="account-name">{account.displayName}</span>
                      <span className="account-meta">{accountMeta(account)}</span>
                    </td>
                    <td>
                      <span className="status-pill status-info">
                        {sourceKindLabel(account.sourceKind)}
                      </span>
                    </td>
                    <td>
                      {readOnly ? (
                        <span className="fine-print">Read-only</span>
                      ) : archiving === account.id ? (
                        <span className="archive-confirm">
                          Archive?{" "}
                          <Button
                            variant="danger"
                            className="btn-small"
                            disabled={busy}
                            onClick={() => void archive(account, true)}
                          >
                            Archive
                          </Button>{" "}
                          <Button
                            variant="ghost"
                            className="btn-small"
                            onClick={() => setArchiving(null)}
                          >
                            Cancel
                          </Button>
                        </span>
                      ) : (
                        <span className="button-row account-actions">
                          {!account.archived ? (
                            <>
                              <Button
                                variant="ghost"
                                className="btn-small"
                                onClick={() => setMode({ kind: "edit", account })}
                              >
                                Edit
                              </Button>
                              {!isDepositoryAccount(account.accountType) ? (
                                <Button
                                  variant="ghost"
                                  className="btn-small"
                                  onClick={() => setMode({ kind: "payment", account })}
                                >
                                  Payment details
                                </Button>
                              ) : null}
                            </>
                          ) : null}
                          <Button
                            variant="ghost"
                            className="btn-small"
                            onClick={() =>
                              account.archived
                                ? void archive(account, false)
                                : setArchiving(account.id)
                            }
                          >
                            {account.archived ? "Restore" : "Archive"}
                          </Button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(event) => setIncludeArchived(event.target.checked)}
            />
            Show archived accounts
          </label>
        </>
      )}
    </section>
  );
}
