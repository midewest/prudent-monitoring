const naira = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", trailingZeroDisplay: "stripIfInteger" });
const volume = new Intl.NumberFormat("en-NG", { maximumFractionDigits: 3 });
const percent = new Intl.NumberFormat("en-NG", { maximumFractionDigits: 2 });
const dateTime = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" });
const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Africa/Lagos" });

/** en-CA writes a date the way date fields and the database do: 2027-01-31. */
const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" });
const month = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** In full, never shortened to millions: ₦80,000,000, or ₦80,000,000.50 when there are kobo. */
export const formatNaira = (amount: number) => naira.format(amount);
export const formatVolume = (amount: number, unit: string) => `${volume.format(amount)} ${unit}`;
/** An estimate to the nearest naira: kobo would claim a precision it doesn't have. */
export const formatEstimate = (amount: number) => formatNaira(Math.round(amount) || 0);
/** In its own currency, to the cent. */
export const formatMoney = (amount: number, currency: string) => new Intl.NumberFormat(currency === "NGN" ? "en-NG" : "en-GB", { style: "currency", currency }).format(amount);
/** "2026-10" as October 2026. */
export const formatMonth = (yearMonth: string) => month.format(new Date(`${yearMonth}-01T00:00:00Z`));
export const formatPercent = (value: number) => `${percent.format(value)}%`;
/** "up 91.8%" or "down 57.5%". */
export const formatChange = (pct: number) => `${pct < 0 ? "down" : "up"} ${formatPercent(Math.abs(Math.round(pct * 10) / 10))}`;
export const formatDate = (iso: string) => date.format(new Date(iso));
/** Between two dates, for a transaction's timeline. */
export const formatPeriod = (from: string, to: string) => `${formatDate(from)} to ${formatDate(to)}`;
/** Today's calendar day where Prudent works, such as 2027-01-31. */
export const todayInLagos = () => day.format(new Date());
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
