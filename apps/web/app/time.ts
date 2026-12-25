const CLOCK = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });
const DAY = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
const plainSpaces = (text: string) => text.replace(/[\u202f\u00a0]/g, " ");

/** The API sends UTC. Twiggy delivers in India, so people read India time, wherever their device is. */
export const indiaClock = (time: string) => `${plainSpaces(CLOCK.format(new Date(time)))} IST`;
export const indiaDayAndClock = (time: string) => `${plainSpaces(DAY.format(new Date(time)))}, ${indiaClock(time)}`;
