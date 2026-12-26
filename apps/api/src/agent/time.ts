const INDIA = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });

/** "26 Dec 2026, 12:27 am IST". For reading only: the database, the API and every comparison keep UTC (TD-58). */
export const inIndia = (time: string | Date) => `${INDIA.format(new Date(time)).replace(/[\u202f\u00a0]/g, " ")} IST`;
