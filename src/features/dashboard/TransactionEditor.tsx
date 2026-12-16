import { useEffect, useRef, useState } from "react";
import { command, sourceKindLabel, type LedgerRow, type TransactionDetail } from "../../lib/bridge";
import { friendlyError } from "../../lib/bridge/errors";
import { formatDateOnly, formatMoney } from "../../lib/formatting";
import { Button } from "../../components/Button";

const TYPES = ["purchase", "refund", "fee", "interest", "payment", "transfer", "other"] as const;

export function TransactionEditor({
  row,
  readOnly,
  onSaved,
  onClose,
}: {
  row: LedgerRow;
  readOnly: boolean;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<TransactionDetail | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [merchantAlias, setMerchantAlias] = useState("");
  const [category, setCategory] = useState("");
  const [typeCorrection, setTypeCorrection] = useState("");
  const [excluded, setExcluded] = useState(false);
  const [notes, setNotes] = useState("");
  const [ruleOpen, setRuleOpen] = useState(false);
  const [ruleMatch, setRuleMatch] = useState("");
  const [ruleCanonical, setRuleCanonical] = useState("");
  const [ruleCategory, setRuleCategory] = useState("");
  const [rulePreview, setRulePreview] = useState<number | null>(null);
  const [rulePreviewError, setRulePreviewError] = useState<string | null>(null);
  const [rulePreviewLoading, setRulePreviewLoading] = useState(false);
  const [ruleBusy, setRuleBusy] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, [row.id]);

  useEffect(() => {
    let cancelled = false;
    setDetail(null);
    setError(null);
    setMessage(null);
    setEditing(false);
    setRuleOpen(false);
    setRulePreview(null);
    setRulePreviewError(null);
    (async () => {
      try {
        const value = await command("transaction_detail", { id: row.id });
        if (cancelled) return;
        setDetail(value);
        setMerchantAlias(value.merchantAlias ?? "");
        setCategory(value.sourceCategory ?? "");
        setTypeCorrection(value.typeCorrection ?? "");
        setExcluded(value.excluded);
        setNotes(value.notes ?? "");
      } catch (caught) {
        if (!cancelled) setError(friendlyError(caught));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [row.id]);

  useEffect(() => {
    if (!ruleOpen) return;
    const matchText = ruleMatch.trim();
    const canonicalMerchant = ruleCanonical.trim();
    if (!matchText || !canonicalMerchant) {
      setRulePreview(null);
      setRulePreviewError(null);
      setRulePreviewLoading(false);
      return;
    }
    let cancelled = false;
    setRulePreviewLoading(true);
    setRulePreviewError(null);
    const timer = window.setTimeout(() => {
      (async () => {
        try {
          const result = await command("merchant_rule_preview", {
            matchType: "contains",
            matchText,
            canonicalMerchant,
            category: ruleCategory.trim() ? ruleCategory.trim() : null,
            priority: 100,
            enabled: true,
          });
          if (!cancelled) setRulePreview(result.matchedCount);
        } catch (caught) {
          if (!cancelled) {
            setRulePreview(null);
            setRulePreviewError(friendlyError(caught));
          }
        } finally {
          if (!cancelled) setRulePreviewLoading(false);
        }
      })();
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [ruleOpen, ruleMatch, ruleCanonical, ruleCategory]);

  async function save() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await command("transaction_override_set", {
        id: row.id,
        override: {
          merchantAlias: merchantAlias.trim() ? merchantAlias.trim() : null,
          category: category.trim() ? category.trim() : null,
          typeCorrection: (typeCorrection || null) as
            | "purchase"
            | "refund"
            | "fee"
            | "interest"
            | "payment"
            | "transfer"
            | "other"
            | null,
          excluded: excluded !== detail?.excluded ? excluded : null,
          notes: notes.trim() ? notes.trim() : null,
        },
      });
      setDetail(updated);
      setEditing(false);
      setMessage("Saved. The source fields are unchanged.");
      onSaved();
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function clearEdits() {
    setBusy(true);
    setError(null);
    try {
      const updated = await command("transaction_override_clear", { id: row.id });
      setDetail(updated);
      setMerchantAlias("");
      setCategory(updated.sourceCategory ?? "");
      setTypeCorrection("");
      setExcluded(false);
      setNotes("");
      setEditing(false);
      setMessage("User edits cleared.");
      onSaved();
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  function openRuleForm() {
    if (!detail) return;
    const match = detail.merchant || detail.rawDescription;
    setRuleMatch(match.slice(0, 120));
    setRuleCanonical((detail.merchantAlias || detail.merchant).slice(0, 120));
    setRuleCategory((detail.category ?? detail.sourceCategory ?? "").slice(0, 80));
    setRulePreview(null);
    setRulePreviewError(null);
    setRuleOpen(true);
  }

  async function saveRule() {
    const matchText = ruleMatch.trim();
    const canonicalMerchant = ruleCanonical.trim();
    if (!matchText || !canonicalMerchant) {
      setRulePreviewError("Enter match text and a merchant name first.");
      return;
    }
    setRuleBusy(true);
    setError(null);
    setMessage(null);
    try {
      await command("merchant_rule_create", {
        matchType: "contains",
        matchText,
        canonicalMerchant,
        category: ruleCategory.trim() ? ruleCategory.trim() : null,
        priority: 100,
        enabled: true,
      });
      setRuleOpen(false);
      setMessage("Rule saved. Matching transactions now use it.");
      onSaved();
      try {
        const refreshed = await command("transaction_detail", { id: row.id });
        setDetail(refreshed);
      } catch {
        // The ledger refresh still shows the rule's effect on the next visit.
      }
    } catch (caught) {
      setRulePreviewError(friendlyError(caught));
    } finally {
      setRuleBusy(false);
    }
  }

  return (
    <aside
      className="detail-panel"
      id="ledger-detail-panel"
      role="region"
      aria-labelledby="detail-title"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div className="detail-head">
        <h2 id="detail-title" ref={headingRef} tabIndex={-1}>
          {detail?.merchant ?? row.merchant}
        </h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close transaction details"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      {error ? (
        <p className="inline-error" role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="inline-notice" role="status">
          {message}
        </p>
      ) : null}

      {!detail ? (
        <p className="muted">Loading transaction details…</p>
      ) : (
        <>
          <dl className="facts">
            <div>
              <dt>Amount</dt>
              <dd>{formatMoney(detail.amountMinor, detail.currency)}</dd>
            </div>
            <div>
              <dt>Reporting date</dt>
              <dd>{formatDateOnly(detail.reportingDate)}</dd>
            </div>
            <div>
              <dt>Date source</dt>
              <dd>{detail.reportingDateSource}</dd>
            </div>
            <div>
              <dt>Purchase / authorization</dt>
              <dd>{detail.authorizedDate ? formatDateOnly(detail.authorizedDate) : "Unknown"}</dd>
            </div>
            <div>
              <dt>Posted</dt>
              <dd>
                {detail.postedDate
                  ? formatDateOnly(detail.postedDate)
                  : detail.pending
                    ? "Pending"
                    : "Unknown"}
              </dd>
            </div>
            <div>
              <dt>Account</dt>
              <dd>
                {detail.accountName}
                {detail.accountLastFour ? ` · ${detail.accountLastFour}` : ""}
              </dd>
            </div>
            <div>
              <dt>Source type</dt>
              <dd>{sourceKindLabel(detail.sourceKind)}</dd>
            </div>
            <div>
              <dt>Effective type</dt>
              <dd>{detail.txType}</dd>
            </div>
            <div>
              <dt>Excluded</dt>
              <dd>{detail.excluded ? "Yes" : "No"}</dd>
            </div>
            {detail.notes ? (
              <div>
                <dt>User notes</dt>
                <dd>{detail.notes}</dd>
              </div>
            ) : null}
          </dl>

          {readOnly ? (
            <p className="fine-print">
              Demo data is read-only. Editing, rules, imports, and exports are disabled.
            </p>
          ) : editing ? (
            <div className="edit-form">
              <label>
                <span className="field-label">Merchant alias</span>
                <input
                  value={merchantAlias}
                  onChange={(event) => setMerchantAlias(event.target.value)}
                  maxLength={120}
                  placeholder={detail.merchant}
                />
              </label>
              <label>
                <span className="field-label">Category</span>
                <input
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                  maxLength={80}
                  placeholder={detail.sourceCategory ?? "Uncategorized"}
                />
              </label>
              <label>
                <span className="field-label">Type correction</span>
                <select
                  value={typeCorrection}
                  onChange={(event) => setTypeCorrection(event.target.value)}
                >
                  <option value="">Use source type ({detail.txType})</option>
                  {TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={excluded}
                  onChange={(event) => setExcluded(event.target.checked)}
                />
                Exclude from spending totals
              </label>
              <label>
                <span className="field-label">Notes</span>
                <textarea
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  maxLength={2000}
                  rows={3}
                />
              </label>
              <div className="button-row">
                <Button variant="primary" onClick={save} disabled={busy}>
                  {busy ? "Saving…" : "Save edits"}
                </Button>
                <Button variant="ghost" onClick={() => setEditing(false)} disabled={busy}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="button-row">
              <Button
                variant="secondary"
                onClick={() => {
                  setRuleOpen(false);
                  setEditing(true);
                }}
              >
                Edit transaction…
              </Button>
              <Button variant="ghost" onClick={clearEdits} disabled={busy || !detail.editedAt}>
                Clear user edits
              </Button>
            </div>
          )}

          {!readOnly && !editing && !ruleOpen ? (
            <div className="rule-capture">
              <p className="fine-print">
                Stop fixing the same merchant every month. Rules update existing matches and future
                imports; one-off edits still take precedence.
              </p>
              <Button variant="ghost" className="btn-small" onClick={openRuleForm}>
                Always categorize this merchant…
              </Button>
            </div>
          ) : null}

          {!readOnly && !editing && ruleOpen ? (
            <div className="edit-form rule-capture">
              <p className="field-label">Always categorize this merchant</p>
              <label>
                <span className="field-label">Match text</span>
                <input
                  value={ruleMatch}
                  onChange={(event) => setRuleMatch(event.target.value)}
                  maxLength={120}
                  aria-label="Rule match text"
                />
              </label>
              <label>
                <span className="field-label">Show merchant as</span>
                <input
                  value={ruleCanonical}
                  onChange={(event) => setRuleCanonical(event.target.value)}
                  maxLength={120}
                  aria-label="Rule merchant name"
                />
              </label>
              <label>
                <span className="field-label">Category (optional)</span>
                <input
                  value={ruleCategory}
                  onChange={(event) => setRuleCategory(event.target.value)}
                  maxLength={80}
                  aria-label="Rule category"
                />
              </label>
              <p
                className={`fine-print rule-preview${
                  rulePreviewError ? " rule-preview-error" : ""
                }`}
                role="status"
              >
                {rulePreviewLoading
                  ? "Checking matching transactions…"
                  : rulePreviewError
                    ? rulePreviewError
                    : rulePreview !== null
                      ? `Matches ${rulePreview} transaction${rulePreview === 1 ? "" : "s"} today.`
                      : "Enter a match and a merchant name to preview."}
              </p>
              <div className="button-row">
                <Button variant="primary" onClick={() => void saveRule()} disabled={ruleBusy}>
                  {ruleBusy ? "Saving…" : "Save rule"}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setRuleOpen(false);
                    setRulePreviewError(null);
                  }}
                  disabled={ruleBusy}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : null}

          <p className="fine-print">Raw description:</p>
          <p className="raw-description">{detail.rawDescription}</p>
        </>
      )}
    </aside>
  );
}
