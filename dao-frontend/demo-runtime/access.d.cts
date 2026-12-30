export function selectSite<T>(sites: T[], projectId: string | null, awardId: string | null, projectOf: (site: T) => string, hasAward: (site: T, id: string) => boolean): T | undefined;
export function ownedTicket<T extends { id: string; role: string }>(tickets: T[], role: string, path: string): T | undefined;
