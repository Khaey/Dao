export type WebCard = {
  id: string; name: string; type: string | null; years: number | null; city: string | null; trades: string[]; areas: string[];
  works: number; photo_id: string | null; rating: number | null; reviews: number;
};
export type WebPage = WebCard & {
  portfolio: Array<{ title: string; year: number | null; place: string | null; photos: string[] }>;
  comments: Array<{ rating: number; comment: string; month: string; response: string | null }>;
};
export const webPhoto = (id: string, small = false) => `/api/public/professionals?photo=${encodeURIComponent(id)}${small ? '&taille=petite' : ''}`;
