import i18next from "i18next";
import english from "./locales/en.json" with { type: "json" };

export const languages = {
  en: { name: "English" },
  vi: { name: "Tiếng Việt", load: () => import("./locales/vi.json", { with: { type: "json" } }) },
  "zh-CN": { name: "简体中文", load: () => import("./locales/zh-CN.json", { with: { type: "json" } }) },
  ja: { name: "日本語", load: () => import("./locales/ja.json", { with: { type: "json" } }) },
  ko: { name: "한국어", load: () => import("./locales/ko.json", { with: { type: "json" } }) },
};

/** @param {readonly string[]} browser */
export function preference(profile, local, browser = []) {
  for (const code of [profile, local]) if (typeof code === "string" && Object.hasOwn(languages, code)) return code;
  for (const tag of browser) {
    try {
      const locale = new Intl.Locale(tag);
      const match = Object.keys(languages).find(code => code === locale.baseName || code === locale.language);
      if (match) return match;
      if (locale.language === "zh" && locale.maximize().script === "Hans") return "zh-CN";
    } catch { /* Ignore malformed browser tags. */ }
  }
  return "en";
}

// Natural English keys let existing stored enums double as translation keys.
// Only the client workspace changes language, after session resolution.
const flatten = groups => Object.assign({}, ...Object.values(groups));
const source = flatten(english);
const engine = i18next.createInstance();
engine.init({
  lng: "en", fallbackLng: "en", load: "currentOnly", initAsync: false,
  keySeparator: false, nsSeparator: false,
  interpolation: { escapeValue: false, skipOnVariables: true },
  resources: { en: { translation: source } },
});
export const locale = () => engine.language;
export async function loadLanguage(code) {
  if (!engine.hasResourceBundle(code, "translation")) {
    const data = (await languages[code].load()).default;
    engine.addResourceBundle(code, "translation", flatten(data));
  }
}
// Scheduled emails can render concurrently. Keep each recipient's locale independent.
export async function translator(code) {
  await loadLanguage(code);
  return engine.getFixedT(code);
}
export function activate(code) {
  engine.changeLanguage(code);
  if (typeof document !== "undefined") {
    document.documentElement.lang = code;
    document.documentElement.dir = engine.dir(code);
  }
}
export function tr(key, values) {
  if (!key) return "";
  if (!Object.hasOwn(source, key) && !Object.hasOwn(source, key + "_other")) return key;
  return engine.t(key, { ...values, defaultValue: key });
}
export function signInError(error) {
  if (error?.code === "user_not_found") return "This email isn’t registered. Select Register to create an account.";
  if (error?.code === "invalid_credentials" || error?.message === "Invalid login credentials")
    return "This email may be unregistered, or the password may be incorrect. New here? Select Register.";
  return serviceError(error);
}

export function serviceError(error) {
  return Object.hasOwn(source, error?.message) ? error.message : "Request failed. Please try again.";
}

export const chargeName = charge => charge.customLabel ? charge.label : tr(charge.label || charge.type);
export const roomName = room => room.wholeProperty ? tr("Whole property") : room.name;
export function transactionName(entry) {
  if (entry.kind !== "Applied") return tr(entry.kind);
  const type = entry.allocations[0]?.type;
  return tr(type === "Rent" ? "Deposit applied to rent" :
    type === "Bill" ? "Deposit applied to bill" : "Deposit applied");
}
export const percentText = n => new Intl.NumberFormat(locale(), { style: "percent" }).format(n / 100);

// Ledger dates represent calendar days. UTC prevents timezone offsets from shifting them.
const dates = new Map();
function dateFormat() {
  const code = locale();
  if (!dates.has(code)) {
    dates.set(code, new Intl.DateTimeFormat(code, {
      month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
    }));
  }
  return dates.get(code);
}
export const calendarDate = iso => iso ? dateFormat().format(new Date(iso)) : "";
export const calendarRange = (from, to) => dateFormat().formatRange(new Date(from), new Date(to));
