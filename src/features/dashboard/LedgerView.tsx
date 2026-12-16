import { useEffect, useMemo, useRef, useState } from "react";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
  type Row,
} from "@tanstack/react-table";
import {
  command,
  isDepositoryAccount,
  type CurrencySubtotal,
  type Dashboard,
  type LedgerPage,
  type LedgerRow,
} from "../../lib/bridge";
import { friendlyError } from "../../lib/bridge/errors";
import { formatDateOnly, formatMoney, formatMonthRange, monthLabel } from "../../lib/formatting";
import { Button } from "../../components/Button";
import { AccountKindIcon } from "../../components/AccountKindIcon";
import { amountTone, dayTotals, merchantMonogram, statusFor } from "./ledgerPresentation";
import { TransactionEditor } from "./TransactionEditor";
import "./ledger.css";

type Mode = "transactions" | "suppliers";
type Status = "all" | "pending" | "posted";

const columnHelper = createColumnHelper<LedgerRow>();

function subtotalLabel(
  subtotals: CurrencySubtotal[],
  amountKey: "eligibleMinor" | "pendingMinor",
  countKey: "eligibleCount" | "pendingCount",
  emptyLabel: string,
): string {
  const values = subtotals
    .filter((item) => item[countKey] > 0)
    .map((item) => `${formatMoney(item[amountKey], item.currency)} ${item.currency}`);
  return values.length > 0 ? values.join(" · ") : emptyLabel;
}

function daySubtotalLabel(rows: LedgerRow[]): string {
  const totals = dayTotals(rows);
  if (totals.length === 0) return "No eligible spend";
  return totals
    .map((total) => {
      const parts: string[] = [];
      if (total.eligibleCount > 0) {
        parts.push(`${formatMoney(total.eligibleMinor, total.currency)} ${total.currency}`);
      }
      if (total.pendingCount > 0) {
        parts.push(`${formatMoney(total.pendingMinor, total.currency)} ${total.currency} pending`);
      }
      return parts.join(" · ");
    })
    .filter(Boolean)
    .join(" · ");
}

export function LedgerView({
  dashboard,
  presetAccountId,
  presetSearch,
  presetNonce,
  onClearPreset,
  onChanged,
  onChangeMonth,
  readOnly,
  presetRow,
  presetRowNonce,
}: {
  dashboard: Dashboard;
  presetAccountId: string | null;
  presetSearch: string | null;
  presetNonce: number;
  onClearPreset: () => void;
  onChanged: () => void;
  onChangeMonth: (month: string) => void;
  readOnly: boolean;
  /** A transaction opened from the command palette, independent of page filters. */
  presetRow?: LedgerRow | null;
  presetRowNonce?: number;
}) {
  const [mode, setMode] = useState<Mode>("transactions");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [account, setAccount] = useState<string>("");
  const [category, setCategory] = useState<string>("");
  const [status, setStatus] = useState<Status>("all");
  const [txType, setTxType] = useState<string>("");
  const [sort, setSort] = useState<string>("date_desc");
  const [pageSize, setPageSize] = useState(50);
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<LedgerPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<LedgerRow | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const restoreFocusId = useRef<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [exportConfirm, setExportConfirm] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const tableWrapRef = useRef<HTMLDivElement>(null);

  const searchInitialized = useRef(false);
  useEffect(() => {
    // The mount-time run already agrees with the empty initial state. Running
    // the debounce then would reset a page the user opened within 250ms.
    if (!searchInitialized.current) {
      searchInitialized.current = true;
      return;
    }
    const timeout = window.setTimeout(() => {
      setSearch(searchInput);
      setPage(0);
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [searchInput]);

  // A page number belongs to one month's bounds. Keep the page and any open
  // detail from leaking into the next month when the header moves.
  useEffect(() => {
    setPage(0);
    setSelected((current) =>
      current &&
      current.reportingDate >= dashboard.startDate &&
      current.reportingDate < dashboard.endDateExclusive
        ? current
        : null,
    );
  }, [dashboard.startDate, dashboard.endDateExclusive]);

  useEffect(() => {
    if (!presetRow || !presetRowNonce) return;
    setMode("transactions");
    setAccount("");
    setCategory("");
    setStatus("all");
    setTxType("");
    setSort("date_desc");
    setPage(0);
    setSearchInput(presetRow.merchant);
    setSearch(presetRow.merchant);
    setSelected(presetRow);
    setAnnouncement(`Details opened for ${presetRow.merchant}.`);
  }, [presetRow, presetRowNonce]);

  useEffect(() => {
    if (presetNonce === 0) return;
    setMode("transactions");
    setAccount(presetAccountId ?? "");
    setSearchInput(presetSearch ?? "");
    setSearch(presetSearch ?? "");
    setPage(0);
    setSelected(null);
  }, [presetNonce, presetAccountId, presetSearch]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const response = await command("ledger_query", {
          startDate: dashboard.startDate,
          endDateExclusive: dashboard.endDateExclusive,
          accountIds: account ? [account] : undefined,
          category: category || null,
          status,
          txType: txType
            ? (txType as
                | "purchase"
                | "refund"
                | "fee"
                | "interest"
                | "payment"
                | "transfer"
                | "other")
            : undefined,
          search: search || null,
          sort: sort as "date_desc" | "date_asc" | "amount_desc" | "amount_asc" | "merchant_asc",
          page,
          pageSize,
        });
        if (!cancelled) setResult(response);
      } catch (caught) {
        if (!cancelled) {
          setError(friendlyError(caught));
          setResult(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    dashboard.startDate,
    dashboard.endDateExclusive,
    account,
    category,
    status,
    txType,
    search,
    sort,
    page,
    pageSize,
    reloadToken,
  ]);

  const grouped = sort === "date_desc" || sort === "date_asc";
  const accountKindById = useMemo(
    () =>
      new Map<string, "cash" | "card">(
        dashboard.overview.accounts.map(
          (account) =>
            [
              account.accountId,
              isDepositoryAccount(account.accountType) ? "cash" : "card",
            ] as const,
        ),
      ),
    [dashboard.overview.accounts],
  );
  const columns = useMemo(() => {
    const dateColumn = columnHelper.accessor("reportingDate", {
      header: "Date",
      cell: (info) => formatDateOnly(info.getValue()),
    });
    const merchantColumn = columnHelper.accessor("merchant", {
      header: "Merchant",
      cell: (info) => (
        <span className="merchant-cell">
          <span className="merchant-monogram" aria-hidden="true">
            {merchantMonogram(info.getValue())}
          </span>
          <span className="merchant-name">{info.getValue()}</span>
        </span>
      ),
    });
    const accountColumn = columnHelper.accessor("accountName", {
      header: "Account",
      cell: (info) => {
        const kind = accountKindById.get(info.row.original.accountId) ?? "card";
        return (
          <span className="ledger-account-cell">
            <AccountKindIcon kind={kind} className="ledger-account-kind" />
            <span className="ledger-account-copy">
              <span className="ledger-account-name">{info.getValue()}</span>
              <span className="ledger-account-sub">
                {kind === "cash" ? "Bank" : "Card"}
                {info.row.original.accountLastFour
                  ? ` · •••• ${info.row.original.accountLastFour}`
                  : ""}
              </span>
            </span>
          </span>
        );
      },
    });
    const categoryColumn = columnHelper.accessor("category", {
      header: "Category",
      cell: (info) => <span className="category-chip">{info.getValue() ?? "Uncategorized"}</span>,
    });
    const statusColumn = columnHelper.accessor("pending", {
      header: "Status",
      cell: (info) => {
        const state = statusFor(info.row.original);
        return (
          <span className={`ledger-status ledger-status-${state.tone}`}>
            <span className="ledger-status-dot" aria-hidden="true" />
            {state.label}
          </span>
        );
      },
    });
    const amountColumn = columnHelper.accessor("amountMinor", {
      header: "Amount",
      cell: (info) => {
        const row = info.row.original;
        return (
          <span className={`amount amount-${amountTone(row)}`}>
            {formatMoney(info.getValue(), row.currency)}
          </span>
        );
      },
    });
    return grouped
      ? [merchantColumn, accountColumn, categoryColumn, statusColumn, amountColumn]
      : [dateColumn, merchantColumn, accountColumn, categoryColumn, statusColumn, amountColumn];
  }, [accountKindById, grouped]);

  const table = useReactTable({
    data: result?.rows ?? [],
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  useEffect(() => {
    const wrap = tableWrapRef.current;
    if (!wrap || !grouped) return;
    const update = () => {
      const head = wrap.querySelector<HTMLElement>("thead");
      const threshold =
        wrap.getBoundingClientRect().top + (head?.getBoundingClientRect().height ?? 33) + 1;
      const headers = Array.from(wrap.querySelectorAll<HTMLElement>(".ledger-day-row th"));
      for (const header of headers) {
        const group = header.closest("tbody");
        const lastRow = group?.lastElementChild as HTMLElement | null;
        const lastRowTop = lastRow ? lastRow.getBoundingClientRect().top : Number.POSITIVE_INFINITY;
        header.classList.toggle("ledger-day-header-hidden", lastRowTop <= threshold + 1);
      }
    };
    update();
    wrap.addEventListener("scroll", update, { passive: true });
    return () => wrap.removeEventListener("scroll", update);
  }, [grouped, result]);

  function clearFilters() {
    setSearchInput("");
    setSearch("");
    setAccount("");
    setCategory("");
    setStatus("all");
    setTxType("");
    setSort("date_desc");
    setPage(0);
    setSelected(null);
    onClearPreset();
  }

  const totalPages = result ? Math.max(1, Math.ceil(result.rowCount / result.pageSize)) : 1;

  // A month with no rows at all is not a filter problem: it is the normal state
  // right after the first sync of a fresh connection at the start of a month.
  // Point at the newest month that does have rows instead of ending in a dead
  // "no transactions" message while the Overview trend shows bars.
  const filtersActive = Boolean(account || category || search || txType || status !== "all");
  const monthEmpty = dashboard.summary.rowCount === 0;
  const latest = dashboard.latestActivity;

  const bodyRows = table.getRowModel().rows;
  const eligibleSubtotalText = result
    ? subtotalLabel(result.subtotals, "eligibleMinor", "eligibleCount", "No eligible rows")
    : "—";
  const pendingSubtotalText = result
    ? subtotalLabel(result.subtotals, "pendingMinor", "pendingCount", "No pending rows")
    : "—";
  const eligibleUsdCount =
    result?.subtotals.find((item) => item.currency === "USD")?.eligibleCount ?? 0;
  const eligibleOtherCount =
    result?.subtotals.reduce(
      (sum, item) => sum + (item.currency === "USD" ? 0 : item.eligibleCount),
      0,
    ) ?? 0;
  const eligibleCount = eligibleUsdCount + eligibleOtherCount;
  // The deeper panel labels its count "Eligible rows · USD". Say which
  // currencies this chip spans so the two numbers do not look contradictory.
  const eligibleScope =
    eligibleCount === 0
      ? "all currencies"
      : eligibleOtherCount === 0
        ? "USD"
        : eligibleUsdCount === 0
          ? "other currencies"
          : `${eligibleUsdCount} USD + ${eligibleOtherCount} other-currency`;
  const dateGroups: Array<{ date: string; rows: Row<LedgerRow>[] }> = [];
  if (grouped) {
    for (const row of bodyRows) {
      const date = row.original.reportingDate;
      const last = dateGroups[dateGroups.length - 1];
      if (last?.date === date) last.rows.push(row);
      else dateGroups.push({ date, rows: [row] });
    }
  }

  const renderRow = (row: Row<LedgerRow>) => {
    const isSelected = selected?.id === row.original.id;
    const triggerId = `ledger-details-${row.original.id}`;
    return (
      <tr
        key={row.id}
        className={isSelected ? "row-selected" : undefined}
        onClick={() => openDetails(row.original)}
      >
        {row.getVisibleCells().map((cell) => (
          <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
        ))}
        <td className="ledger-actions-cell">
          <button
            id={triggerId}
            type="button"
            className="ledger-details-btn"
            aria-label={`View details for ${row.original.merchant}`}
            aria-expanded={isSelected}
            aria-controls={isSelected ? "ledger-detail-panel" : undefined}
            onClick={(event) => {
              event.stopPropagation();
              openDetails(row.original);
            }}
            onFocus={(event) => ensureRowVisible(event.currentTarget)}
          >
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
              <path d="m6 3.5 4.5 4.5L6 12.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </td>
      </tr>
    );
  };

  function openDetails(row: LedgerRow) {
    setSelected(row);
    setAnnouncement(`Details opened for ${row.merchant}.`);
  }

  // Focus restoration waits for the panel to unmount; doing it in a RAF can
  // race the commit and leave focus on <body>.
  useEffect(() => {
    if (selected !== null) return;
    const id = restoreFocusId.current;
    if (!id) return;
    restoreFocusId.current = null;
    document.getElementById(id)?.focus();
  }, [selected]);

  function closeDetails() {
    if (selected) restoreFocusId.current = `ledger-details-${selected.id}`;
    setSelected(null);
    setAnnouncement("");
  }

  function openSupplier(key: string) {
    setMode("transactions");
    setSearchInput(key);
    setSearch(key);
    setPage(0);
  }

  // The table's own day headings are sticky inside its scroll container. When
  // focus lands on a row control that sits under those headings, nudge the
  // scroll position so the focus ring is actually visible. scroll-padding /
  // scroll-margin in CSS cover programmatic scrollIntoView too.
  function ensureRowVisible(button: HTMLButtonElement) {
    const wrap = tableWrapRef.current;
    const row = button.closest("tr");
    if (!wrap || !row) return;
    const wrapBox = wrap.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    const theadHeight = wrap.querySelector("thead")?.getBoundingClientRect().height ?? 0;
    const dayHeader = row.parentElement?.querySelector<HTMLElement>(":scope > .ledger-day-row");
    const dayHeight = dayHeader && dayHeader !== row ? dayHeader.getBoundingClientRect().height : 0;
    const visibleTop = wrapBox.top + theadHeight + dayHeight + 4;
    if (rowBox.top < visibleTop) {
      wrap.scrollTop -= visibleTop - rowBox.top;
    } else if (rowBox.bottom > wrapBox.bottom - 4) {
      wrap.scrollTop += rowBox.bottom - (wrapBox.bottom - 4);
    }
  }

  function refreshAfterEdit() {
    setReloadToken((value) => value + 1);
    onChanged();
  }

  async function exportCsv() {
    setError(null);
    setExportMessage(null);
    try {
      const response = await command("export_ledger_csv", {
        query: {
          startDate: dashboard.startDate,
          endDateExclusive: dashboard.endDateExclusive,
          accountIds: account ? [account] : undefined,
          category: category || null,
          status,
          txType: txType
            ? (txType as
                | "purchase"
                | "refund"
                | "fee"
                | "interest"
                | "payment"
                | "transfer"
                | "other")
            : undefined,
          search: search || null,
          sort: sort as "date_desc" | "date_asc" | "amount_desc" | "amount_asc" | "merchant_asc",
          page: 0,
          pageSize,
        },
      });
      setExportConfirm(false);
      setExportMessage(
        response.rows === 1
          ? "Exported 1 row as plaintext CSV."
          : `Exported ${response.rows} rows as plaintext CSV.`,
      );
    } catch (caught) {
      setError(friendlyError(caught));
    }
  }

  return (
    <section className="dashboard" aria-labelledby="transactions-title">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Ledger</p>
          <h1 id="transactions-title">
            {mode === "transactions" ? "Transactions" : "By supplier"}
          </h1>
          <p className="muted">
            {monthLabel(dashboard.month)} ·{" "}
            {formatMonthRange(dashboard.startDate, dashboard.endDateExclusive)} · cards and bank
            accounts
          </p>
        </div>
        <div className="heading-actions">
          {!readOnly ? (
            <Button variant="ghost" className="btn-small" onClick={() => setExportConfirm(true)}>
              Export CSV…
            </Button>
          ) : null}
          <div className="segmented" role="group" aria-label="Ledger view">
            <button
              type="button"
              aria-pressed={mode === "transactions"}
              className={mode === "transactions" ? "segment segment-active" : "segment"}
              onClick={() => setMode("transactions")}
            >
              Transactions
            </button>
            <button
              type="button"
              aria-pressed={mode === "suppliers"}
              className={mode === "suppliers" ? "segment segment-active" : "segment"}
              onClick={() => setMode("suppliers")}
            >
              By supplier
            </button>
          </div>
        </div>
      </header>

      {exportMessage ? (
        <p className="inline-notice" role="status">
          {exportMessage}
        </p>
      ) : null}

      {exportConfirm ? (
        <div className="export-warning" role="alert">
          <strong>Plaintext export.</strong>
          <p>
            This writes a plaintext CSV to a location you choose. SQLCipher does not protect it,
            cloud-synced folders are outside this app's control, and the file is written owner-only
            (0600).
          </p>
          <div className="button-row">
            <Button variant="primary" onClick={() => void exportCsv()}>
              Choose destination…
            </Button>
            <Button variant="ghost" onClick={() => setExportConfirm(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      {mode === "transactions" ? (
        <>
          <div className="filter-bar filter-bar-sticky" role="search">
            <label className="filter-field filter-search">
              <span className="field-label">Search</span>
              <input
                aria-label="Search transactions"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Merchant or description"
                maxLength={120}
              />
            </label>
            <label className="filter-field">
              <span className="field-label">Account</span>
              <select
                aria-label="Filter by account"
                value={account}
                onChange={(event) => {
                  setAccount(event.target.value);
                  setPage(0);
                }}
              >
                <option value="">All accounts</option>
                {dashboard.overview.accounts.map((item) => (
                  <option key={item.accountId} value={item.accountId}>
                    {item.displayName}
                  </option>
                ))}
              </select>
            </label>
            <label className="filter-field">
              <span className="field-label">Category</span>
              <select
                aria-label="Filter by category"
                value={category}
                onChange={(event) => {
                  setCategory(event.target.value);
                  setPage(0);
                }}
              >
                <option value="">All categories</option>
                {dashboard.summary.categories.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.key}
                  </option>
                ))}
              </select>
            </label>
            <label className="filter-field">
              <span className="field-label">Status</span>
              <select
                aria-label="Filter by status"
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value as Status);
                  setPage(0);
                }}
              >
                <option value="all">All</option>
                <option value="posted">Posted</option>
                <option value="pending">Pending</option>
              </select>
            </label>
            <label className="filter-field">
              <span className="field-label">Type</span>
              <select
                aria-label="Filter by type"
                value={txType}
                onChange={(event) => {
                  setTxType(event.target.value);
                  setPage(0);
                }}
              >
                <option value="">All types</option>
                <option value="purchase">Purchases</option>
                <option value="refund">Refunds</option>
                <option value="fee">Fees</option>
                <option value="interest">Interest</option>
                <option value="payment">Payments</option>
                <option value="transfer">Transfers</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label className="filter-field">
              <span className="field-label">Sort</span>
              <select
                aria-label="Sort transactions"
                value={sort}
                onChange={(event) => {
                  setSort(event.target.value);
                  setPage(0);
                }}
              >
                <option value="date_desc">Newest first</option>
                <option value="date_asc">Oldest first</option>
                <option value="amount_desc">Largest amount</option>
                <option value="amount_asc">Smallest amount</option>
                <option value="merchant_asc">Merchant A–Z</option>
              </select>
            </label>
            <Button variant="ghost" className="btn-small" onClick={clearFilters}>
              Clear filters
            </Button>
          </div>

          <div className="ledger-meta" role="status">
            <span>{result?.rowCount ?? 0} rows · all currencies</span>
            <span>
              {eligibleCount} eligible · {eligibleScope}
            </span>
            <span>
              Eligible subtotal: <strong className="amount">{eligibleSubtotalText}</strong>
            </span>
            <span>
              Pending subtotal: <strong className="amount">{pendingSubtotalText}</strong>
            </span>
            {filtersActive ? <span className="status-pill status-info">Filtered</span> : null}
          </div>

          {error ? (
            <p className="inline-error" role="alert">
              {error}
            </p>
          ) : null}

          <p className="sr-only" role="status" aria-live="polite">
            {announcement}
          </p>

          <div className={selected ? "ledger-layout" : "ledger-layout ledger-layout-full"}>
            <div className="table-wrap ledger-table-wrap" ref={tableWrapRef}>
              <table className="ledger-table">
                <caption className="sr-only">
                  Transactions for {monthLabel(dashboard.month)}
                </caption>
                <thead>
                  {table.getHeaderGroups().map((headerGroup) => (
                    <tr key={headerGroup.id}>
                      {headerGroup.headers.map((header) => (
                        <th key={header.id} scope="col">
                          {header.isPlaceholder
                            ? null
                            : flexRender(header.column.columnDef.header, header.getContext())}
                        </th>
                      ))}
                      <th scope="col" className="ledger-actions-head">
                        <span className="sr-only">Details</span>
                      </th>
                    </tr>
                  ))}
                </thead>
                {grouped ? (
                  dateGroups.map((group) => (
                    <tbody className="ledger-day-group" key={group.date}>
                      <tr className="ledger-day-row">
                        <th scope="rowgroup" colSpan={columns.length + 1}>
                          <span className="ledger-day-inner">
                            <span className="ledger-day-date">{formatDateOnly(group.date)}</span>
                            <span className="ledger-day-subtotal">
                              {daySubtotalLabel(group.rows.map((row) => row.original))}
                              <span className="ledger-day-page">page subtotal</span>
                            </span>
                          </span>
                        </th>
                      </tr>
                      {group.rows.map(renderRow)}
                    </tbody>
                  ))
                ) : (
                  <tbody>{bodyRows.map(renderRow)}</tbody>
                )}
              </table>
              {loading ? <p className="muted ledger-loading">Loading transactions…</p> : null}
              {!loading && result && result.rows.length === 0 ? (
                <div className="ledger-empty">
                  {monthEmpty ? (
                    <>
                      <p className="empty-row">No transactions in {monthLabel(dashboard.month)}.</p>
                      {latest === null ? (
                        <p className="ledger-empty-hint">
                          Nothing has been synced or imported yet. Sync a bank connection or import
                          a CSV in Settings.
                        </p>
                      ) : latest.month !== dashboard.month ? (
                        <>
                          <p className="ledger-empty-hint">
                            Latest activity is {monthLabel(latest.month)} —{" "}
                            {latest.count === 1
                              ? "1 transaction"
                              : `${latest.count.toLocaleString()} transactions`}
                            .
                          </p>
                          <Button
                            variant="ghost"
                            className="btn-small"
                            onClick={() => onChangeMonth(latest.month)}
                          >
                            View {monthLabel(latest.month)}
                          </Button>
                        </>
                      ) : null}
                    </>
                  ) : filtersActive ? (
                    <p className="empty-row">
                      No transactions match these filters. Try clearing them or another month.
                    </p>
                  ) : (
                    <p className="empty-row">No transactions on this page.</p>
                  )}
                </div>
              ) : null}
            </div>

            {selected ? (
              <TransactionEditor
                row={selected}
                readOnly={readOnly}
                onSaved={refreshAfterEdit}
                onClose={closeDetails}
              />
            ) : null}
          </div>

          <div className="pagination">
            <Button
              variant="ghost"
              className="btn-small"
              disabled={page === 0}
              title={page === 0 ? "You’re on the first page" : undefined}
              onClick={() => setPage((value) => Math.max(0, value - 1))}
            >
              Previous
            </Button>
            <span>
              Page {page + 1} of {totalPages}
            </span>
            <Button
              variant="ghost"
              className="btn-small"
              disabled={page + 1 >= totalPages}
              title={page + 1 >= totalPages ? "You’re on the last page" : undefined}
              onClick={() => setPage((value) => value + 1)}
            >
              Next
            </Button>
            <label className="filter-field">
              <span className="field-label">Rows</span>
              <select
                aria-label="Rows per page"
                value={pageSize}
                onChange={(event) => {
                  setPageSize(Number(event.target.value));
                  setPage(0);
                }}
              >
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </label>
          </div>
        </>
      ) : (
        <div className="table-wrap suppliers-panel">
          <p className="muted suppliers-intro">
            Gross purchases, refunds, and net spend per USD supplier for{" "}
            {monthLabel(dashboard.month)}. Other currencies stay separate. Select a supplier to see
            its transactions.
          </p>
          {dashboard.summary.suppliers.length === 0 ? (
            <p className="empty-row">No eligible spending in this month.</p>
          ) : (
            <table className="ledger-table suppliers-table">
              <caption className="sr-only">USD supplier totals</caption>
              <thead>
                <tr>
                  <th scope="col">Supplier</th>
                  <th scope="col">Gross</th>
                  <th scope="col">Refunds</th>
                  <th scope="col">Net</th>
                  <th scope="col">Transactions</th>
                  <th scope="col" className="ledger-actions-head">
                    <span className="sr-only">Details</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {dashboard.summary.suppliers.map((supplier) => (
                  <tr key={supplier.key} onClick={() => openSupplier(supplier.key)}>
                    <td>{supplier.key}</td>
                    <td className="amount">{formatMoney(supplier.grossMinor)}</td>
                    <td className="amount-credit">{formatMoney(supplier.refundsMinor)}</td>
                    <td className="amount">{formatMoney(supplier.netMinor)}</td>
                    <td>{supplier.count}</td>
                    <td className="ledger-actions-cell">
                      <button
                        type="button"
                        className="ledger-details-btn"
                        aria-label={`View transactions for ${supplier.key}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          openSupplier(supplier.key);
                        }}
                      >
                        <svg
                          viewBox="0 0 16 16"
                          fill="none"
                          stroke="currentColor"
                          aria-hidden="true"
                        >
                          <path
                            d="m6 3.5 4.5 4.5L6 12.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="fine-print suppliers-note">
            USD supplier totals reconcile exactly to the eligible USD ledger rows:{" "}
            {formatMoney(dashboard.summary.reconciliation.supplierNetMinor)}.
          </p>
        </div>
      )}
    </section>
  );
}
