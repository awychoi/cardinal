import { useEffect, useMemo, useState } from "react";
import { BridgeError, command, type AccountPayload, type Settings } from "../../lib/bridge";
import { friendlyError } from "../../lib/bridge/errors";
import {
  detectTimeZone,
  FALLBACK_TIMEZONE,
  formatTimeZonePreview,
  timeZoneSummary,
} from "../../lib/timezone";
import { AccountForm } from "../accounts/AccountForm";
import { ImportExportPanel } from "../settings/ImportExportPanel";
import { BrandLogo } from "../../components/BrandLogo";
import { Button } from "../../components/Button";
import { TimezoneSelect } from "../../components/TimezoneSelect";
import type { ThemeMode } from "../../theme/schema";

type Step = "start" | "account" | "import" | "timezone" | "finish";
type Intent = "manual" | "import" | "bank" | null;

export type OnboardingDestination = "overview" | "import" | "connect";

const BASE_STEPS: { id: Step; label: string; optional?: boolean }[] = [
  { id: "start", label: "Start" },
  { id: "timezone", label: "Timezone" },
  { id: "finish", label: "Ready" },
];

function stepsFor(intent: Intent): { id: Step; label: string; optional?: boolean }[] {
  if (intent === "manual") {
    return [
      { id: "start", label: "Start" },
      { id: "account", label: "Manual account", optional: true },
      { id: "timezone", label: "Timezone" },
      { id: "finish", label: "Ready" },
    ];
  }
  if (intent === "import") {
    return [
      { id: "start", label: "Start" },
      { id: "account", label: "Account" },
      { id: "import", label: "Import", optional: true },
      { id: "timezone", label: "Timezone" },
      { id: "finish", label: "Ready" },
    ];
  }
  return BASE_STEPS;
}

export function OnboardingWizard({
  mode,
  settings,
  onSettingsChanged,
  onFinished,
  onOpenDemo,
}: {
  mode: ThemeMode;
  settings: Settings;
  onSettingsChanged: (settings: Settings) => void;
  onFinished: (settings: Settings, destination: OnboardingDestination) => void;
  onOpenDemo?: () => Promise<void>;
}) {
  const [step, setStep] = useState<Step>("start");
  const [intent, setIntent] = useState<Intent>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [accountName, setAccountName] = useState<string | null>(null);
  const [importCompleted, setImportCompleted] = useState(false);
  const detected = useMemo(() => detectTimeZone(), []);
  const [timezone, setTimezone] = useState(() =>
    settings.timezone && settings.timezone !== FALLBACK_TIMEZONE
      ? settings.timezone
      : detected.zone,
  );

  const steps = useMemo(() => stepsFor(intent), [intent]);
  const stepIndex = steps.findIndex((item) => item.id === step);

  useEffect(() => {
    if (!steps.some((item) => item.id === step)) setStep("start");
  }, [steps, step]);

  function go(next: Step) {
    setStep(next);
    setError(null);
    setNotice(null);
  }

  function choose(next: Exclude<Intent, null>) {
    setIntent(next);
    setAccountName(null);
    setImportCompleted(false);
    if (next === "bank") go("timezone");
    else go("account");
  }

  async function addAccount(payload: AccountPayload) {
    setBusy(true);
    setError(null);
    try {
      const account = await command("account_create", payload);
      setAccountName(account.displayName);
      setNotice(null);
      go(intent === "import" ? "import" : "timezone");
    } catch (caught) {
      if (caught instanceof BridgeError && caught.code === "invalid_input") throw caught;
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function saveTimezone() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await command("settings_update", { timezone });
      onSettingsChanged(result.settings);
      setStep("finish");
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    setBusy(true);
    setError(null);
    try {
      const result = await command("settings_update", { timezone, onboardingCompleted: true });
      const destination: OnboardingDestination =
        intent === "bank"
          ? "connect"
          : intent === "import" && !importCompleted
            ? "import"
            : "overview";
      onFinished(result.settings, destination);
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function openDemo() {
    if (!onOpenDemo) return;
    setBusy(true);
    setError(null);
    try {
      await onOpenDemo();
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  const timezonePreview = formatTimeZonePreview(timezone);
  const destinationSummary =
    intent === "bank"
      ? "Bank connections in Settings"
      : intent === "import" && !importCompleted
        ? "CSV import in Settings"
        : "Overview";

  return (
    <main className="wizard" id="wizard-main" tabIndex={-1} aria-labelledby="wizard-title">
      <div className={`wizard-card${step === "import" ? " wizard-card-wide" : ""}`}>
        <header className="wizard-header">
          <div className="vault-brand">
            <BrandLogo mode={mode} />
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={() => void finish()}
            disabled={busy}
          >
            Skip setup
          </button>
        </header>

        <ol className="wizard-steps" aria-label="Setup progress">
          {steps.map((item, index) => (
            <li
              key={item.id}
              className={`wizard-step${index === stepIndex ? " wizard-step-active" : ""}${
                index < stepIndex ? " wizard-step-past" : ""
              }`}
              aria-current={index === stepIndex ? "step" : undefined}
            >
              <span className="wizard-step-number" aria-hidden="true">
                {index + 1}
              </span>
              <span>
                {item.label}
                {item.optional ? <span className="wizard-step-optional"> · optional</span> : null}
              </span>
            </li>
          ))}
        </ol>
        <p className="wizard-progress">
          You can change all of this later in Settings. The vault is already encrypted.
        </p>

        {step === "start" ? (
          <>
            <h1 id="wizard-title">Start with what you have.</h1>
            <p className="muted">
              Choose how to bring your money in. Plaid sync is optional and needs your own Plaid
              developer credentials, so it lives in Settings after the ledger opens.
            </p>
            <div className="onboarding-doors" role="group" aria-label="Ways to start">
              <section className="onboarding-door">
                <span className="onboarding-door-index" aria-hidden="true">
                  01
                </span>
                <h2>Add an account manually</h2>
                <p>
                  Enter a card limit and what it owes now, or a bank balance. Best for a complete
                  starting position without linking anything.
                </p>
                <Button
                  variant="primary"
                  onClick={() => choose("manual")}
                  disabled={busy}
                  aria-label="Add an account manually"
                >
                  Add an account manually
                </Button>
              </section>
              <section className="onboarding-door">
                <span className="onboarding-door-index" aria-hidden="true">
                  02
                </span>
                <h2>Import a statement</h2>
                <p>
                  Bring a CSV statement for an account you add. Cardinal maps the columns once and
                  remembers the mapping for that account.
                </p>
                <Button
                  variant="secondary"
                  onClick={() => choose("import")}
                  disabled={busy}
                  aria-label="Import a statement"
                >
                  Import a statement
                </Button>
              </section>
              <section className="onboarding-door">
                <span className="onboarding-door-index" aria-hidden="true">
                  03
                </span>
                <h2>Connect a bank</h2>
                <p>
                  Automatic sync through Plaid. Set it up after setup in Settings → Accounts → Bank
                  connections; credentials stay in the macOS Keychain.
                </p>
                <Button
                  variant="secondary"
                  onClick={() => choose("bank")}
                  disabled={busy}
                  aria-label="Connect a bank"
                >
                  Connect a bank
                </Button>
              </section>
            </div>

            {onOpenDemo ? (
              <div className="onboarding-demo">
                <Button variant="ghost" onClick={() => void openDemo()} disabled={busy}>
                  Preview with demo data
                </Button>
                <span className="fine-print">
                  Opens the separate synthetic ledger. Your new vault stays locked, and nothing is
                  sent.
                </span>
              </div>
            ) : null}
          </>
        ) : step === "account" ? (
          <>
            <h1 id="wizard-title">
              {intent === "import" ? "Add the account for this statement." : "Add an account."}
            </h1>
            <p className="muted">
              {intent === "import"
                ? "The CSV import runs on the next step. Pick the card or bank account the statement belongs to."
                : "Enter a card or bank account now, or skip and add it later in Settings → Accounts."}
            </p>
            <AccountForm submitLabel="Add account" busy={busy} onSubmit={addAccount} />
            <div className="button-row">
              <Button variant="ghost" onClick={() => go("timezone")} disabled={busy}>
                Skip for now
              </Button>
              <Button variant="ghost" onClick={() => go("start")} disabled={busy}>
                Back
              </Button>
            </div>
          </>
        ) : step === "import" ? (
          <>
            <h1 id="wizard-title">Import a statement.</h1>
            <p className="muted">
              Imported CSV files stay local. The mapping is remembered for this account on the next
              import.
            </p>
            {accountName ? (
              <p className="inline-notice" role="status">
                Account added: <strong>{accountName}</strong>. Choose its CSV file below.
              </p>
            ) : null}
            <ImportExportPanel onChanged={() => setImportCompleted(true)} />
            <div className="button-row">
              <Button variant="primary" onClick={() => go("timezone")} disabled={busy}>
                Continue
              </Button>
              <Button variant="ghost" onClick={() => go("account")} disabled={busy}>
                Back
              </Button>
            </div>
          </>
        ) : step === "timezone" ? (
          <>
            <h1 id="wizard-title">Set your reporting timezone.</h1>
            <p className="muted">
              Calendar months are evaluated in this timezone. Change it if your statements are based
              somewhere else.
            </p>
            {accountName ? (
              <p className="inline-notice" role="status">
                Added {accountName}. You can add more accounts in Settings → Accounts.
              </p>
            ) : null}

            <div className="wizard-field">
              <label className="field-label" htmlFor="onboarding-timezone">
                Reporting timezone
              </label>
              <TimezoneSelect
                id="onboarding-timezone"
                value={timezone}
                onChange={setTimezone}
                disabled={busy}
              />
            </div>
            <p className="fine-print">
              {detected.detected ? (
                <>
                  Detected from this Mac: <strong>{timeZoneSummary(detected.zone)}</strong>.{" "}
                  {timezone !== detected.zone ? "You selected a different zone below. " : ""}
                </>
              ) : (
                <>
                  Could not detect this Mac&apos;s timezone, so{" "}
                  <strong>{timeZoneSummary(FALLBACK_TIMEZONE)}</strong> is selected.{" "}
                </>
              )}
              You can change this later in Settings → Lock &amp; idle.
            </p>
            {timezonePreview ? (
              <p className="fine-print">It is currently {timezonePreview} in this timezone.</p>
            ) : null}
            {detected.detected && timezone !== detected.zone ? (
              <div>
                <Button variant="ghost" onClick={() => setTimezone(detected.zone)} disabled={busy}>
                  Use detected timezone
                </Button>
              </div>
            ) : null}

            <div className="button-row">
              <Button variant="primary" onClick={() => void saveTimezone()} disabled={busy}>
                {busy ? "Saving…" : "Continue"}
              </Button>
              <Button variant="ghost" onClick={() => go("start")} disabled={busy}>
                Back
              </Button>
            </div>
          </>
        ) : (
          <>
            <h1 id="wizard-title">You&apos;re all set.</h1>
            <p className="muted">Your ledger is unlocked. You can change any of this later.</p>
            <dl className="facts">
              <div>
                <dt>Passphrase</dt>
                <dd>Never stored · native sheet only</dd>
              </div>
              <div>
                <dt>Accounts</dt>
                <dd>{accountName ?? "None yet"}</dd>
              </div>
              <div>
                <dt>Statement import</dt>
                <dd>
                  {intent === "import"
                    ? importCompleted
                      ? "Imported"
                      : "Opens after setup"
                    : "Not started"}
                </dd>
              </div>
              <div>
                <dt>Bank connection</dt>
                <dd>
                  {intent === "bank" ? "Opens in Settings after setup" : "Optional, set up later"}
                </dd>
              </div>
              <div>
                <dt>Timezone</dt>
                <dd>{timeZoneSummary(timezone)}</dd>
              </div>
            </dl>

            <div className="wizard-callout">
              <strong>Where this lands</strong>
              <p>After finishing, Cardinal opens {destinationSummary}.</p>
              <ul className="wizard-next-list">
                <li>
                  <strong>CSV import and account mapping</strong> — Settings → Accounts → CSV import
                </li>
                <li>
                  <strong>Bank connections and Plaid credentials</strong> — Settings → Accounts →
                  Bank connections
                </li>
                <li>
                  <strong>Themes, timezone, and idle lock</strong> — Settings
                </li>
              </ul>
            </div>

            <div className="button-row">
              <Button variant="primary" onClick={() => void finish()} disabled={busy}>
                {busy ? "Finishing…" : "Finish setup"}
              </Button>
              <Button variant="ghost" onClick={() => go("timezone")} disabled={busy}>
                Back
              </Button>
            </div>
          </>
        )}

        {error ? (
          <p className="inline-error" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="inline-notice" role="status">
            {notice}
          </p>
        ) : null}
        <p className="fine-print">
          Your passphrase is already set. There is no recovery if it is lost.
        </p>
      </div>
    </main>
  );
}
