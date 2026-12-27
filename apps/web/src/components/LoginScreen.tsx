import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ChevronLeft, Loader2, Server } from "lucide-react";
import { useTranslation } from "react-i18next";
import { normalizeInstanceUrl } from "@edgeever/shared/public-demo";
import { Button } from "@/components/ui/button";
import { GitHubRepositoryLink } from "@/components/GitHubRepositoryLink";
import { Input } from "@/components/ui/input";

export type CloudOAuthProvider = "google" | "apple" | "github";

export type MfaLoginStepProps = {
  username: string;
  isSubmitting: boolean;
  error: string | null;
  onSubmit: (payload: { code: string } | { recoveryCode: string }) => void;
  onBack: () => void;
};

interface LoginScreenProps {
  error: { message: string; diagnosticCode: string; rayId?: string } | null;
  instanceUrl?: string;
  isSubmitting: boolean;
  onSubmit: (payload: { instanceUrl?: string; username: string; password: string }) => void;
  /** Desktop-only OAuth handoff into the default hosted workspace. */
  onCloudOAuth?: (provider: CloudOAuthProvider) => void;
  cloudOAuthProvider?: CloudOAuthProvider | null;
  onCloudOAuthReopen?: () => void;
  onCloudOAuthCancel?: () => void;
  /** Second step after the password was accepted for a TOTP account. */
  mfa?: MfaLoginStepProps | null;
}

const DEFAULT_CLOUD_HOST = "app.edgeever.app";
const LOGIN_INPUT_CLASSNAME =
  "h-11 rounded-xl bg-slate-50/70 px-3.5 focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-slate-900/12 dark:bg-white/[0.04] dark:focus-visible:ring-white/15";
const LOGIN_SUBMIT_CLASSNAME =
  "h-11 w-full justify-center rounded-xl bg-[#2a3037] font-semibold text-white hover:bg-[#363c44] disabled:bg-slate-400 disabled:opacity-70 dark:bg-[#e8eaed] dark:text-[#141619] dark:hover:bg-white";
const LOGIN_LINK_CLASSNAME =
  "text-xs text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline dark:text-slate-400 dark:hover:text-slate-100";

const isCustomSelfHostedUrl = (raw?: string): boolean => {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.hostname.toLowerCase() !== DEFAULT_CLOUD_HOST;
  } catch {
    return true;
  }
};

const EdgeEverBrandMark = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 1024 1024"
    className="h-11 w-11 shrink-0 rounded-xl"
    role="img"
    aria-label="EdgeEver"
  >
    <defs>
      <linearGradient
        id="ee-login-tile"
        gradientUnits="userSpaceOnUse"
        x1="100"
        y1="100"
        x2="924"
        y2="924"
        colorInterpolation="sRGB"
      >
        <stop offset="0%" stopColor="#36d98e" />
        <stop offset="100%" stopColor="#12c578" />
      </linearGradient>
    </defs>
    <rect x="100" y="100" width="824" height="824" rx="188" fill="url(#ee-login-tile)" />
    <g transform="translate(100 100) scale(0.74234234) translate(-72 -72)">
      <path
        fill="#07130b"
        fillRule="evenodd"
        d="M253.5 707.5Q249 678 249.5 655Q250 632 253.5 611.5Q257 591 264.5 568.5Q272 546 281 530Q290 514 287 485Q284 456 283.5 417Q283 378 285 351.5Q287 325 292 299Q297 273 304.5 254.5Q312 236 318.5 227.5Q325 219 336 213Q347 207 358.5 207.5Q370 208 383 213.5Q396 219 407 226.5Q418 234 428 242.5Q438 251 455 268.5Q472 286 485.5 303.5Q499 321 510.5 339Q522 357 528 368.5Q534 380 534 385.5Q534 391 532.5 394.5Q531 398 527.5 401Q524 404 518 405Q512 406 507 404Q502 402 499.5 399.5Q497 397 491.5 386Q486 375 474 357Q462 339 450.5 324.5Q439 310 426 296.5Q413 283 400.5 272.5Q388 262 377 255.5Q366 249 361 248Q356 247 352.5 249.5Q349 252 344.5 261Q340 270 337 280Q334 290 329 325.5Q324 361 323.5 400Q323 439 327 479.5Q331 520 321 538Q311 556 306 568.5Q301 581 297 596Q293 611 291 624.5Q289 638 289 661Q289 684 292 702Q295 720 301 739.5Q307 759 315.5 776.5Q324 794 335 810Q346 826 358 838.5Q370 851 386.5 863.5Q403 876 419.5 884.5Q436 893 456 899.5Q476 906 501 909.5Q526 913 529.5 916Q533 919 534.5 922Q536 925 536 931.5Q536 938 532.5 943Q529 948 524 950Q519 952 505.5 951Q492 950 473 946Q454 942 426 931Q398 920 385.5 912.5Q373 905 359.5 894.5Q346 884 333.5 871.5Q321 859 313 849Q305 839 291 815Q277 791 267.5 764Q258 737 253.5 707.5ZM719 941.5Q716 936 717 929Q718 922 721 918.5Q724 915 727 913.5Q730 912 749 910Q768 908 785 903.5Q802 899 823 889.5Q844 880 860.5 868.5Q877 857 887.5 847Q898 837 911 820Q924 803 932 788.5Q940 774 947.5 753.5Q955 733 959.5 708Q964 683 964 660.5Q964 638 960.5 617.5Q957 597 952.5 582.5Q948 568 943.5 558Q939 548 931 535Q923 522 927 479Q931 436 930.5 400Q930 364 925.5 329Q921 294 917 280Q913 266 909 258.5Q905 251 902 249Q899 247 893 248.5Q887 250 867.5 264Q848 278 835.5 290.5Q823 303 810.5 318Q798 333 783.5 354Q769 375 762 387.5Q755 400 751 402.5Q747 405 742 405.5Q737 406 732 404Q727 402 723.5 397Q720 392 720.5 385Q721 378 736.5 353Q752 328 768 307.5Q784 287 803.5 267Q823 247 834 238Q845 229 858.5 221Q872 213 881 210Q890 207 899.5 207Q909 207 918.5 212Q928 217 935.5 226.5Q943 236 949.5 252Q956 268 960 286Q964 304 967.5 344.5Q971 385 970.5 418Q970 451 967 482.5Q964 514 972 528Q980 542 986 558Q992 574 996 591Q1000 608 1002 624.5Q1004 641 1003.5 667Q1003 693 998 719.5Q993 746 985 768Q977 790 964.5 812Q952 834 940 849Q928 864 915.5 876Q903 888 892.5 896Q882 904 858 917Q834 930 820 935Q806 940 789.5 944Q773 948 753 950Q733 952 727.5 949.5Q722 947 719 941.5ZM378.5 728Q373 718 373 714.5Q373 711 375.5 708Q378 705 387 699Q396 693 405 689Q414 685 426 682.5Q438 680 447.5 680Q457 680 467.5 682Q478 684 490 690Q502 696 512.5 706.5Q523 717 530.5 733Q538 749 539.5 762Q541 775 537 778Q533 781 515.5 784Q498 787 481 786.5Q464 786 451 783Q438 780 428.5 775.5Q419 771 412 766Q405 761 394.5 749.5Q384 738 378.5 728ZM713.5 778Q710 775 710.5 767Q711 759 714 749Q717 739 723.5 727.5Q730 716 740.5 706Q751 696 762 690.5Q773 685 785.5 682.5Q798 680 813 681Q828 682 843.5 688Q859 694 869.5 702.5Q880 711 880 714.5Q880 718 871.5 732Q863 746 853 755.5Q843 765 830.5 772Q818 779 804 782.5Q790 786 772.5 786.5Q755 787 736 784Q717 781 713.5 778ZM406 710Q395 716 398 722.5Q401 729 410 738.5Q419 748 427 753Q435 758 441 760Q447 762 444.5 749.5Q442 737 442.5 726.5Q443 716 445 707.5Q447 699 432 701.5Q417 704 406 710ZM819.5 701Q806 699 808 708.5Q810 718 810 730.5Q810 743 808 750.5Q806 758 806 760Q806 762 807 762Q808 762 815 759Q822 756 830.5 750Q839 744 846 736Q853 728 855.5 722Q858 716 845.5 709.5Q833 703 819.5 701ZM471 759.5Q469 763 469 765Q469 767 472 767.5Q475 768 488.5 768Q502 768 512 766Q522 764 519.5 754Q517 744 511 734Q505 724 498.5 718Q492 712 484.5 708Q477 704 475.5 704Q474 704 475 723Q476 742 474.5 749Q473 756 471 759.5ZM733 750.5Q730 759 730 761.5Q730 764 737 765.5Q744 767 763.5 767Q783 767 779.5 752Q776 737 776 730.5Q776 724 778 714Q780 704 770.5 708Q761 712 753 719.5Q745 727 740.5 734.5Q736 742 733 750.5ZM592.5 848.5Q588 841 588 836.5Q588 832 590 829Q592 826 599.5 822.5Q607 819 613.5 818Q620 817 626.5 817Q633 817 642.5 819Q652 821 655 822.5Q658 824 661.5 828.5Q665 833 664.5 838Q664 843 659.5 850Q655 857 645 867Q635 877 631.5 878.5Q628 880 625 879.5Q622 879 617.5 876Q613 873 605 864.5Q597 856 592.5 848.5Z"
      />
    </g>
  </svg>
);

const GoogleIcon = () => (
  <svg className="block h-[18px] w-[18px]" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z" />
    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.29v3.1A12 12 0 0 0 12 24Z" />
    <path fill="#FBBC05" d="M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.99-3.1Z" />
    <path fill="#EA4335" d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.99 3.1C6.23 6.87 8.88 4.76 12 4.76Z" />
  </svg>
);

const AppleIcon = () => (
  <svg className="block h-[19px] w-[19px] -translate-y-[1px]" viewBox="3 2.8 18 18.2" fill="currentColor" aria-hidden="true">
    <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
  </svg>
);

const GitHubProviderIcon = () => (
  <svg className="block h-[18px] w-[18px]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 2C6.477 2 2 6.59 2 12.253c0 4.53 2.865 8.372 6.839 9.728.5.094.683-.222.683-.494 0-.244-.009-.89-.014-1.747-2.782.619-3.369-1.375-3.369-1.375-.455-1.183-1.11-1.498-1.11-1.498-.908-.636.069-.623.069-.623 1.004.072 1.532 1.057 1.532 1.057.892 1.568 2.341 1.115 2.91.852.091-.663.349-1.115.635-1.371-2.221-.259-4.555-1.139-4.555-5.068 0-1.12.39-2.035 1.03-2.752-.103-.26-.446-1.302.098-2.714 0 0 .84-.276 2.75 1.051A9.38 9.38 0 0 1 12 6.844c.85.004 1.705.118 2.504.346 1.909-1.327 2.748-1.051 2.748-1.051.546 1.412.203 2.454.1 2.714.64.717 1.028 1.632 1.028 2.752 0 3.939-2.338 4.806-4.566 5.06.359.317.679.944.679 1.903 0 1.374-.012 2.482-.012 2.819 0 .275.18.594.688.493C19.138 20.621 22 16.78 22 12.253 22 6.59 17.523 2 12 2Z" />
  </svg>
);

const PROVIDER_DISPLAY_NAMES: Record<CloudOAuthProvider, string> = {
  google: "Google",
  apple: "Apple",
  github: "GitHub",
};

const MfaLoginForm = ({ username, isSubmitting, error, onSubmit, onBack }: MfaLoginStepProps) => {
  const { t } = useTranslation();
  const [useRecovery, setUseRecovery] = useState(false);
  const [code, setCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;
    if (useRecovery) {
      if (recoveryCode.trim().length >= 10) onSubmit({ recoveryCode: recoveryCode.trim() });
    } else if (code.length === 6) {
      onSubmit({ code });
    }
  };

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      {error ? (
        <div className="rounded-xl border border-rose-100 bg-rose-50/80 px-3.5 py-3 text-rose-800 dark:border-rose-900/40 dark:bg-rose-950/30 dark:text-rose-200" role="alert">
          <p className="text-sm font-medium leading-6">{error}</p>
        </div>
      ) : null}
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          {useRecovery ? t("twoFactor.loginRecoveryTitle") : t("twoFactor.loginTitle")}
        </h2>
        <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
          {useRecovery ? t("twoFactor.loginRecoveryDescription") : t("twoFactor.loginDescription", { username })}
        </p>
      </div>
      {useRecovery ? (
        <label className="block">
          <span className="mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-200">{t("twoFactor.recoveryCode")}</span>
          <Input
            autoFocus
            autoCapitalize="characters"
            autoComplete="off"
            className={`${LOGIN_INPUT_CLASSNAME} font-mono tracking-wider`}
            maxLength={32}
            spellCheck={false}
            value={recoveryCode}
            onChange={(event) => setRecoveryCode(event.target.value)}
          />
          <span className="mt-1.5 block text-xs text-slate-500 dark:text-slate-400">{t("twoFactor.recoveryCodeHint")}</span>
        </label>
      ) : (
        <label className="block">
          <span className="mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-200">{t("twoFactor.loginCode")}</span>
          <Input
            autoFocus
            autoComplete="one-time-code"
            className={`${LOGIN_INPUT_CLASSNAME} text-center font-mono text-xl tracking-[0.5em]`}
            inputMode="numeric"
            maxLength={6}
            placeholder="000000"
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
          />
        </label>
      )}
      <Button
        className={LOGIN_SUBMIT_CLASSNAME}
        size="md"
        type="submit"
        variant="solid"
        disabled={isSubmitting || (useRecovery ? recoveryCode.trim().length < 10 : code.length !== 6)}
      >
        {isSubmitting
          ? t("twoFactor.loginVerifying")
          : useRecovery ? t("twoFactor.loginRecoverySubmit") : t("twoFactor.loginVerify")}
      </Button>
      <div className="flex flex-wrap justify-between gap-2">
        <button type="button" className={LOGIN_LINK_CLASSNAME} onClick={() => setUseRecovery((value) => !value)}>
          {useRecovery ? t("twoFactor.useCode") : t("twoFactor.useRecoveryCode")}
        </button>
        <button type="button" className={LOGIN_LINK_CLASSNAME} disabled={isSubmitting} onClick={onBack}>
          {t("twoFactor.loginBackToPassword")}
        </button>
      </div>
    </form>
  );
};

const DEMO_LOGIN_CREDENTIALS = {
  username: "ee-demo",
  password: "demo#dZ6Q29Zjfor%",
};

const getDefaultLoginCredentials = () => {
  const hostname = window.location.hostname;
  const isDemoHost = hostname === "demo.edgeever.org" || hostname.startsWith("edgeever-demo.");

  return isDemoHost ? DEMO_LOGIN_CREDENTIALS : { username: "", password: "" };
};

export const LoginScreen = ({
  error,
  instanceUrl: initialInstanceUrl,
  isSubmitting,
  onSubmit,
  onCloudOAuth,
  cloudOAuthProvider = null,
  onCloudOAuthReopen,
  onCloudOAuthCancel,
  mfa,
}: LoginScreenProps) => {
  const { t, i18n } = useTranslation();
  const supportsQuickOAuth = Boolean(onCloudOAuth && initialInstanceUrl !== undefined);
  const [showSelfHostedForm, setShowSelfHostedForm] = useState(
    () => !supportsQuickOAuth || isCustomSelfHostedUrl(initialInstanceUrl),
  );
  const [instanceUrl, setInstanceUrl] = useState(() =>
    isCustomSelfHostedUrl(initialInstanceUrl) ? (initialInstanceUrl ?? "") : "",
  );
  const [username, setUsername] = useState(() => getDefaultLoginCredentials().username);
  const [password, setPassword] = useState(() => getDefaultLoginCredentials().password);
  const oauthStackRef = useRef<HTMLDivElement | null>(null);
  const [oauthLabelWidth, setOauthLabelWidth] = useState<number | null>(null);

  const showingOAuthView = supportsQuickOAuth && !showSelfHostedForm && !mfa;

  useLayoutEffect(() => {
    if (!showingOAuthView || cloudOAuthProvider) return;
    const container = oauthStackRef.current;
    if (!container) return;
    const labels = Array.from(container.querySelectorAll<HTMLElement>("[data-oauth-label]"));
    if (labels.length === 0) return;
    for (const el of labels) el.style.minWidth = "";
    let maxWidth = 0;
    for (const el of labels) {
      const width = el.getBoundingClientRect().width;
      if (width > maxWidth) maxWidth = width;
    }
    setOauthLabelWidth(maxWidth > 0 ? Math.ceil(maxWidth) : null);
  }, [showingOAuthView, cloudOAuthProvider, i18n.resolvedLanguage]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if ((initialInstanceUrl !== undefined && !instanceUrl.trim()) || !username.trim() || !password) {
      return;
    }

    onSubmit({
      ...(initialInstanceUrl !== undefined ? { instanceUrl: normalizeInstanceUrl(instanceUrl) } : {}),
      username: username.trim(),
      password,
    });
  };

  const errorBanner = error ? (
    <div
      className="rounded-xl border border-rose-100 bg-rose-50/80 px-3.5 py-3 text-rose-800 transition duration-150 animate-shake dark:border-rose-900/40 dark:bg-rose-950/30 dark:text-rose-200"
      role="alert"
    >
      <p className="text-sm font-medium leading-6">{error.message}</p>
      <p className="mt-1 font-mono text-xs text-rose-500 dark:text-rose-300">
        {t("login.diagnosticCode", { code: error.diagnosticCode })}
      </p>
      {error.rayId ? (
        <p className="mt-0.5 break-all font-mono text-xs text-rose-500 dark:text-rose-300">
          {t("login.cloudflareRayId", { id: error.rayId })}
        </p>
      ) : null}
    </div>
  ) : null;

  const oauthLabelStyle = oauthLabelWidth ? { minWidth: `${oauthLabelWidth}px` } : undefined;

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-[var(--workspace-canvas)] px-4 py-8 text-[#2a3037] dark:text-[#eceff3]">
      <section className="relative w-full max-w-[404px] rounded-2xl border border-slate-200/90 bg-card/95 p-7 shadow-[0_20px_50px_rgb(42_48_55/0.08)] backdrop-blur-md sm:p-8 dark:border-white/10 dark:shadow-[0_24px_60px_rgb(0_0_0/0.45)]">
        <div className="mb-7 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            <EdgeEverBrandMark />
            <div className="min-w-0">
              <h1 className="text-[19px] font-bold leading-tight tracking-tight text-[#2a3037] dark:text-[#eceff3]">
                {t("login.title")}
              </h1>
              <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                {t("login.subtitle")}
              </p>
            </div>
          </div>
          <GitHubRepositoryLink
            className="h-8 w-8 shrink-0 justify-center rounded-full border border-slate-200/90 bg-slate-50/70 text-slate-500 opacity-75 transition hover:border-slate-300 hover:bg-card hover:text-slate-900 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-400 dark:hover:text-white"
            iconClassName="h-3.5 w-3.5"
          />
        </div>

        {mfa ? (
          <MfaLoginForm {...mfa} />
        ) : showingOAuthView ? (
          <div className="space-y-3">
            {errorBanner}
            {cloudOAuthProvider ? (
              <div className="space-y-4 rounded-xl border border-slate-200/90 bg-slate-50/80 p-5 text-center dark:border-white/10 dark:bg-white/[0.04]">
                <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-card text-slate-700 dark:border-white/10 dark:text-slate-200">
                  <Loader2 className="h-4 w-4 animate-spin" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#2a3037] dark:text-[#eceff3]">
                    {t("login.oauthWaitingTitle", { provider: PROVIDER_DISPLAY_NAMES[cloudOAuthProvider] })}
                  </p>
                  <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    {t("login.oauthWaitingDescription")}
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 pt-1">
                  {onCloudOAuthReopen ? (
                    <button
                      type="button"
                      className="h-8 rounded-lg border border-slate-200 bg-card px-3 text-xs font-medium text-[#2a3037] transition hover:bg-slate-50 dark:border-white/10 dark:text-[#eceff3] dark:hover:bg-white/[0.06]"
                      onClick={onCloudOAuthReopen}
                    >
                      {t("login.oauthReopenBrowser")}
                    </button>
                  ) : null}
                  {onCloudOAuthCancel ? (
                    <button
                      type="button"
                      className="h-8 rounded-lg px-3 text-xs font-medium text-slate-500 transition hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                      onClick={onCloudOAuthCancel}
                    >
                      {t("common.cancel")}
                    </button>
                  ) : null}
                </div>
              </div>
            ) : (
              <div ref={oauthStackRef} className="space-y-2.5">
                {(
                  [
                    { id: "google", label: t("login.continueWithGoogle"), icon: <GoogleIcon /> },
                    { id: "apple", label: t("login.continueWithApple"), icon: <AppleIcon /> },
                    { id: "github", label: t("login.continueWithGitHub"), icon: <GitHubProviderIcon /> },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-slate-200/90 bg-card px-4 text-[14px] font-medium text-[#2a3037] transition hover:border-slate-300 hover:bg-slate-50/80 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15 dark:border-white/12 dark:text-[#eceff3] dark:hover:border-white/20 dark:hover:bg-white/[0.05]"
                    onClick={() => onCloudOAuth?.(item.id)}
                  >
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center">
                      {item.icon}
                    </span>
                    <span
                      data-oauth-label
                      style={oauthLabelStyle}
                      className="whitespace-nowrap text-left"
                    >
                      {item.label}
                    </span>
                  </button>
                ))}

                <p className="pt-1.5 text-center text-xs leading-relaxed text-slate-400 dark:text-slate-500">
                  {t("login.oauthSameEmailHint")}
                </p>

                <div className="pt-4">
                  <div className="mb-3.5 flex items-center gap-3">
                    <div className="h-px flex-1 bg-slate-200/90 dark:bg-white/10" />
                    <span className="text-xs text-slate-400 dark:text-slate-500">{t("login.dividerOr")}</span>
                    <div className="h-px flex-1 bg-slate-200/90 dark:bg-white/10" />
                  </div>
                  <button
                    type="button"
                    className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-slate-200/90 bg-slate-50/70 px-4 text-[13px] font-medium text-slate-600 transition hover:border-slate-300 hover:bg-card hover:text-[#2a3037] dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:border-white/20 dark:hover:text-white"
                    onClick={() => setShowSelfHostedForm(true)}
                  >
                    <Server className="h-4 w-4 shrink-0" />
                    <span>{t("login.connectSelfHosted")}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <form className="space-y-4" onSubmit={handleSubmit}>
            {supportsQuickOAuth ? (
              <div className="-mt-2 mb-1 flex items-center justify-between">
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 transition hover:text-[#2a3037] hover:underline dark:text-slate-400 dark:hover:text-white"
                  onClick={() => setShowSelfHostedForm(false)}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>{t("login.backToQuickSignIn")}</span>
                </button>
                <span className="text-xs font-medium text-slate-400 dark:text-slate-500">
                  {t("login.selfHostedLabel")}
                </span>
              </div>
            ) : null}

            {errorBanner}

            {initialInstanceUrl !== undefined ? (
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {t("login.desktopInstanceUrl")}
                </span>
                <Input
                  autoCapitalize="none"
                  autoComplete="url"
                  autoCorrect="off"
                  className={LOGIN_INPUT_CLASSNAME}
                  inputMode="url"
                  placeholder={t("login.instanceUrlPlaceholder")}
                  required
                  spellCheck={false}
                  value={instanceUrl}
                  onChange={(event) => setInstanceUrl(event.target.value)}
                />
              </label>
            ) : null}

            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                {t("login.username")}
              </span>
              <Input
                autoComplete="username"
                className={LOGIN_INPUT_CLASSNAME}
                required
                value={username}
                onChange={(event) => setUsername(event.target.value)}
              />
            </label>

            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                {t("login.password")}
              </span>
              <Input
                autoComplete="current-password"
                className={LOGIN_INPUT_CLASSNAME}
                required
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>

            <Button
              className={`${LOGIN_SUBMIT_CLASSNAME} mt-1`}
              size="md"
              type="submit"
              variant="solid"
              disabled={isSubmitting}
            >
              {isSubmitting ? t("login.submitting") : t("login.submit")}
            </Button>
          </form>
        )}
      </section>
    </main>
  );
};
