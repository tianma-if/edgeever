import {
  CLOUD_PLANS_API_URL,
  FALLBACK_CLOUD_PRICING_SNAPSHOT,
  computeEffectivePlanPrice,
  formatPaidPlanCta,
  formatPricingSubCopy,
  formatPromoTag,
  getPlanFromSnapshot,
  isPromoActiveAt,
  normalizeCloudPlansApiPayload,
  type CloudPricingSnapshot,
  type PaidCloudPlanCode,
} from "../data/cloud-pricing";
import type { SiteLocale } from "../i18n";

const SESSION_CACHE_KEY = "edgeever.cloud.plans.v1";
const SESSION_CACHE_TTL_MS = 5 * 60 * 1000;

let inFlightPromise: Promise<CloudPricingSnapshot | null> | null = null;

function readCachedSnapshot(): CloudPricingSnapshot | null {
  try {
    const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts?: number; data?: unknown };
    if (typeof parsed.ts !== "number" || Date.now() - parsed.ts > SESSION_CACHE_TTL_MS) {
      sessionStorage.removeItem(SESSION_CACHE_KEY);
      return null;
    }
    return normalizeCloudPlansApiPayload(parsed.data);
  } catch {
    return null;
  }
}

function writeCachedPayload(data: unknown): void {
  try {
    sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

async function fetchLiveCloudPricing(): Promise<CloudPricingSnapshot | null> {
  const cached = readCachedSnapshot();
  if (cached) return cached;

  if (!inFlightPromise) {
    inFlightPromise = (async () => {
      try {
        const res = await fetch(CLOUD_PLANS_API_URL, {
          method: "GET",
          credentials: "omit",
          headers: { Accept: "application/json" },
        });
        if (!res.ok) return null;
        const json = await res.json();
        const normalized = normalizeCloudPlansApiPayload(json);
        if (normalized) {
          writeCachedPayload(json);
        }
        return normalized;
      } catch {
        return null;
      } finally {
        inFlightPromise = null;
      }
    })();
  }
  return inFlightPromise;
}

function setCardHighlightState(card: HTMLElement, isRecommended: boolean): void {
  const highlightedClasses = ["shadow-[0_20px_50px_rgba(35,122,115,0.12)]", "ring-2", "ring-brand"];
  const regularClasses = ["shadow-[0_8px_28px_rgba(15,23,42,0.05)]", "ring-1", "ring-black/[0.06]"];

  if (isRecommended) {
    card.classList.remove(...regularClasses);
    card.classList.add(...highlightedClasses);
  } else {
    card.classList.remove(...highlightedClasses);
    card.classList.add(...regularClasses);
  }

  const badge = card.querySelector<HTMLElement>("[data-cloud-recommended-badge]");
  if (badge) {
    badge.classList.toggle("hidden", !isRecommended);
    badge.classList.toggle("inline-flex", isRecommended);
  }

  const cta = card.querySelector<HTMLElement>("[data-cloud-cta]");
  if (cta) {
    cta.classList.toggle("bg-brand", isRecommended);
    cta.classList.toggle("bg-ink", !isRecommended);
  }
}

function applySnapshotToPricingPage(root: HTMLElement, snapshot: CloudPricingSnapshot): void {
  const localeAttr = root.dataset.cloudLocale === "en-US" ? "en-US" : "zh-CN";
  const currency = localeAttr === "zh-CN" ? "CNY" : "USD";
  const promo = isPromoActiveAt(snapshot.publicPromo) ? snapshot.publicPromo : null;
  const promoTagText = formatPromoTag(promo, localeAttr);

  const cards = root.querySelectorAll<HTMLElement>("[data-cloud-plan]");
  cards.forEach((card) => {
    const code = card.dataset.cloudPlan;
    if (code !== "pro" && code !== "ultra") return;
    const plan = getPlanFromSnapshot(snapshot, code as PaidCloudPlanCode);
    const computed = computeEffectivePlanPrice(plan, currency, promo);

    const priceEl = card.querySelector<HTMLElement>("[data-cloud-price]");
    if (priceEl) priceEl.textContent = computed.currentFormatted;

    const origEl = card.querySelector<HTMLElement>("[data-cloud-orig-price]");
    if (origEl) {
      origEl.textContent = computed.hasDiscount ? computed.originalFormatted : "";
      origEl.classList.toggle("hidden", !computed.hasDiscount);
    }

    const promoTagEl = card.querySelector<HTMLElement>("[data-cloud-promo-tag]");
    if (promoTagEl) {
      promoTagEl.textContent = computed.hasDiscount ? promoTagText : "";
      promoTagEl.classList.toggle("hidden", !computed.hasDiscount || !promoTagText);
      promoTagEl.classList.toggle("inline-flex", computed.hasDiscount && Boolean(promoTagText));
    }

    const subEl = card.querySelector<HTMLElement>("[data-cloud-sub]");
    if (subEl) {
      subEl.textContent = formatPricingSubCopy(plan, localeAttr, promo);
    }

    const ctaEl = card.querySelector<HTMLElement>("[data-cloud-cta]");
    if (ctaEl) {
      ctaEl.textContent = formatPaidPlanCta(plan.name, localeAttr, promo);
    }

    setCardHighlightState(card, snapshot.recommendedPlan === code);
  });
}

function applySnapshotToHomeDeploy(root: HTMLElement, snapshot: CloudPricingSnapshot): void {
  const locale = (root.dataset.cloudLocale || "en-US") as SiteLocale;
  const currency = locale === "zh-CN" ? "CNY" : "USD";
  const pro = getPlanFromSnapshot(snapshot, "pro");
  const promo = isPromoActiveAt(snapshot.publicPromo) ? snapshot.publicPromo : null;
  const computed = computeEffectivePlanPrice(pro, currency, promo);
  const promoTagText = formatPromoTag(promo, locale);

  const priceEl = root.querySelector<HTMLElement>("[data-cloud-price]");
  if (priceEl) priceEl.textContent = computed.currentFormatted;

  const origEl = root.querySelector<HTMLElement>("[data-cloud-orig-price]");
  if (origEl) {
    origEl.textContent = computed.hasDiscount ? computed.originalFormatted : "";
    origEl.classList.toggle("hidden", !computed.hasDiscount);
  }

  const promoTagEl = root.querySelector<HTMLElement>("[data-cloud-promo-tag]");
  if (promoTagEl) {
    promoTagEl.textContent = computed.hasDiscount ? promoTagText : "";
    promoTagEl.classList.toggle("hidden", !computed.hasDiscount || !promoTagText);
    promoTagEl.classList.toggle("inline-flex", computed.hasDiscount && Boolean(promoTagText));
  }
}

function applySnapshotToAllRoots(snapshot: CloudPricingSnapshot): void {
  const roots = document.querySelectorAll<HTMLElement>("[data-cloud-pricing-root]");
  roots.forEach((root) => {
    const kind = root.dataset.cloudPricingRoot;
    if (kind === "pricing-page") {
      applySnapshotToPricingPage(root, snapshot);
    } else if (kind === "home-deploy") {
      applySnapshotToHomeDeploy(root, snapshot);
    }
  });
}

function expireStaleBakedPromoImmediately(): void {
  const roots = document.querySelectorAll<HTMLElement>("[data-cloud-pricing-root]");
  roots.forEach((root) => {
    const bakedEndsAt = root.dataset.cloudPromoEndsAt;
    if (!bakedEndsAt) return;
    const endsMs = Date.parse(bakedEndsAt);
    if (Number.isFinite(endsMs) && Date.now() > endsMs) {
      const kind = root.dataset.cloudPricingRoot;
      if (kind === "pricing-page") {
        applySnapshotToPricingPage(root, FALLBACK_CLOUD_PRICING_SNAPSHOT);
      } else if (kind === "home-deploy") {
        applySnapshotToHomeDeploy(root, FALLBACK_CLOUD_PRICING_SNAPSHOT);
      }
      delete root.dataset.cloudPromoEndsAt;
    }
  });
}

export function initCloudPricingSync(): void {
  const roots = document.querySelectorAll<HTMLElement>("[data-cloud-pricing-root]");
  if (roots.length === 0) return;

  expireStaleBakedPromoImmediately();

  void fetchLiveCloudPricing().then((snapshot) => {
    if (!snapshot) return;
    applySnapshotToAllRoots(snapshot);
  });
}
