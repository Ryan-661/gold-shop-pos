import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { InventoryRegistration } from "../core/gold/inventoryRegistration";
import type { InventoryErrorCode } from "../services/inventory";
import { formatExactPreviewValue } from "./jewelryPreviewModel";

interface Match {
  readonly item: InventoryRegistration;
  readonly sold: boolean;
}
const codeId = (text: string) =>
  /^ITEM-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i
    .exec(text)?.[1]
    ?.toLowerCase();

/** Read-only discovery. A match never grants sale/posting authority. */
export function CheckoutItemLookup({
  initialItemId,
  selected,
  locked,
  onSelect,
}: {
  initialItemId: string | null;
  selected: InventoryRegistration | null;
  locked: boolean;
  onSelect: (item: InventoryRegistration | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const api = window.inventory;
  const [text, setText] = useState("");
  const [matches, setMatches] = useState<readonly Match[]>([]);
  const [nextAfter, setNextAfter] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [state, setState] = useState<
    "idle" | "loading" | "checking" | "ready" | "error"
  >("idle");
  const [error, setError] = useState<InventoryErrorCode>();
  const generation = useRef(0),
    initialized = useRef(false);
  const lockedNow = useRef(locked);
  lockedNow.current = locked;
  const current = (token: number) =>
    token === generation.current && !lockedNow.current;
  const loading = state === "loading" || state === "checking";

  function fail(code: InventoryErrorCode, token: number) {
    if (!current(token)) return;
    setError(code);
    setState("error");
  }
  async function inspect(id: string, token: number, select: boolean) {
    if (!current(token)) return;
    if (!api) return fail("inventory_storage_unavailable", token);
    if (select) onSelect(null);
    setState("checking");
    try {
      const result = await api.detail(id);
      if (!current(token)) return;
      if (!result.ok) return fail(result.error, token);
      const match = { item: result.value.item, sold: !!result.value.sale };
      setMatches((previous) => {
        const found = previous.some(({ item }) => item.id === match.item.id);
        return found
          ? previous.map((row) => (row.item.id === match.item.id ? match : row))
          : [...previous, match];
      });
      if (
        select &&
        !match.sold &&
        match.item.purity &&
        match.item.measurements.netGold
      )
        onSelect(match.item);
      setState("ready");
    } catch {
      fail("inventory_storage_unavailable", token);
    }
  }
  async function load(query: string, after: string | null, autoSelect = false) {
    if (lockedNow.current) return;
    const token = ++generation.current;
    if (autoSelect && codeId(query)) onSelect(null);
    setError(undefined);
    setState("loading");
    if (after === null) {
      setMatches([]);
      setNextAfter(null);
    }
    setSearch(query);
    if (!api) return fail("inventory_storage_unavailable", token);
    try {
      const result = await api.list({ search: query, after });
      if (!current(token)) return;
      if (!result.ok) return fail(result.error, token);
      const page = result.value;
      setMatches((previous) => {
        const rows = after === null ? [] : previous;
        const ids = new Set(rows.map(({ item }) => item.id));
        return [
          ...rows,
          ...page.items
            .filter((item) => !ids.has(item.id))
            .map((item) => ({ item, sold: false })),
        ];
      });
      setNextAfter(page.nextAfter);
      setState("ready");
      // Only a sole, complete exact-code result can select automatically.
      // Descriptions/partial codes and paged/ambiguous results require a click.
      const exact =
        page.items.length === 1 &&
        page.nextAfter === null &&
        page.items[0]!.lookupCode.toLowerCase() === query.toLowerCase();
      if (autoSelect && exact) await inspect(page.items[0]!.id, token, true);
      else if (page.items.length === 0 && codeId(query))
        // Available-stock search intentionally omits sold stock. Detail explains
        // a scanned sold code without changing that API's availability contract.
        await inspect(codeId(query)!, token, false);
    } catch {
      fail("inventory_storage_unavailable", token);
    }
  }
  useEffect(() => {
    if (locked)
      setState((previous) =>
        previous === "loading" || previous === "checking" ? "idle" : previous,
      );
    if (!locked && !initialized.current) {
      const pending = initialItemId
        ? inspect(initialItemId, ++generation.current, true)
        : load("", null);
      const token = generation.current;
      void pending.then(() => {
        if (current(token)) initialized.current = true;
      });
    }
    return () => {
      generation.current++;
    };
    // One initial inventory/deep-link read; later searches are explicit actions.
  }, [api, locked, initialItemId]);

  function submitSearch() {
    if (!lockedNow.current) {
      initialized.current = true;
      void load(text.trim(), null, true);
    }
  }
  return (
    <section className="checkout-lookup" aria-labelledby="sale-lookup-title">
      <h2 id="sale-lookup-title">{t("checkout.lookup.title")}</h2>
      <form
        role="search"
        aria-label={t("checkout.lookup.title")}
        onSubmit={(event) => {
          event.preventDefault();
          submitSearch();
        }}
      >
        <fieldset disabled={locked}>
          <label htmlFor="sale-item-search">{t("checkout.lookup.label")}</label>
          <div className="checkout-lookup-controls">
            <input
              id="sale-item-search"
              type="search"
              maxLength={200}
              autoComplete="off"
              value={text}
              aria-describedby="sale-lookup-hint"
              onChange={(event) => {
                initialized.current = true;
                generation.current++;
                setText(event.currentTarget.value);
                setMatches([]);
                setNextAfter(null);
                setError(undefined);
                setState("idle");
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                if (!event.nativeEvent.isComposing && event.keyCode !== 229)
                  submitSearch();
              }}
            />
            <button
              id="sale-item-search-submit"
              type="submit"
              disabled={locked || loading}
            >
              {t("checkout.lookup.search")}
            </button>
          </div>
          <p id="sale-lookup-hint">{t("checkout.lookup.hint")}</p>
          <div aria-live="polite" role="status">
            {locked
              ? t("checkout.lookup.locked")
              : state === "loading"
                ? t("checkout.lookup.loading")
                : state === "checking"
                  ? t("checkout.lookup.checking")
                  : state === "idle"
                    ? t("checkout.lookup.prompt")
                    : state === "ready"
                      ? matches.length
                        ? t("checkout.lookup.count", { count: matches.length })
                        : t("checkout.lookup.empty")
                      : ""}
          </div>
          {error && <p role="alert">{t(`inventory.errors.${error}`)}</p>}
          {matches.length > 1 && <p>{t("checkout.lookup.ambiguous")}</p>}
          <ul
            className="checkout-lookup-results"
            aria-label={t("checkout.lookup.matches")}
          >
            {matches.map(({ item, sold }) => {
              const reasons = [
                sold && "sold",
                !item.purity && "purity",
                !item.measurements.netGold && "net",
              ].filter(Boolean);
              return (
                <li key={item.id} data-checkout-match={item.id}>
                  <div>
                    <strong>{item.draft.title}</strong>
                    <p className="checkout-item-code">{item.lookupCode}</p>
                    <p>
                      {t("checkout.purity")}:{" "}
                      {item.purity
                        ? item.purity.names[
                            i18n.resolvedLanguage === "my" ? "my" : "en"
                          ]
                        : t("inventory.unknown")}
                      {" · "}
                      {t("inventory.fields.netGold")}:{" "}
                      {item.measurements.netGold
                        ? `${formatExactPreviewValue(item.measurements.netGold.conversion.exactValue)} g`
                        : t("inventory.unknown")}
                    </p>
                    {reasons.map((reason) => (
                      <p key={String(reason)}>
                        {t(`checkout.lookup.${reason}`)}
                      </p>
                    ))}
                  </div>
                  <button
                    type="button"
                    id={`sale-select-${item.id}`}
                    aria-label={`${t("checkout.lookup.select")}: ${item.lookupCode}`}
                    disabled={locked || loading || !!reasons.length}
                    onClick={() => {
                      initialized.current = true;
                      setError(undefined);
                      void inspect(item.id, ++generation.current, true);
                    }}
                  >
                    {t("checkout.lookup.select")}
                  </button>
                </li>
              );
            })}
          </ul>
          <button
            id="sale-item-more"
            type="button"
            disabled={locked || loading || nextAfter === null}
            onClick={() => void load(search, nextAfter)}
          >
            {t("checkout.lookup.more")}
          </button>
          {nextAfter !== null && <p>{t("checkout.lookup.moreHint")}</p>}
        </fieldset>
      </form>
      <div data-checkout-selected role="status">
        <strong>{t("checkout.lookup.selected")}</strong>
        {selected ? (
          <p>
            {selected.draft.title} —{" "}
            <span className="checkout-item-code">{selected.lookupCode}</span>
          </p>
        ) : (
          <p>{t("checkout.lookup.none")}</p>
        )}
      </div>
    </section>
  );
}
